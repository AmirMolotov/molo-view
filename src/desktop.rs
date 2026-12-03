use crate::web_url;
use serde::Deserialize;
use std::{
    cell::Cell,
    collections::HashMap,
    error::Error,
    fmt::Write,
    path::PathBuf,
    ptr::null_mut,
    rc::Rc,
    time::{Duration, Instant},
};
use tao::{
    dpi::{LogicalSize, PhysicalPosition, PhysicalSize},
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy},
    platform::windows::{IconExtWindows, WindowBuilderExtWindows, WindowExtWindows},
    window::{Fullscreen, Icon, Window, WindowBuilder},
};
use webview2_com::{
    AcceleratorKeyPressedEventHandler,
    Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_8, COREWEBVIEW2_KEY_EVENT_KIND, COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN,
        COREWEBVIEW2_PHYSICAL_KEY_STATUS,
    },
};
use windows_core::Interface;
use windows_sys::Win32::{
    Foundation::{HWND, POINT},
    Graphics::Gdi::ScreenToClient,
    Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG},
    UI::WindowsAndMessaging::{
        GetCursorPos, GetForegroundWindow, MessageBoxW, ShowWindow, MB_ICONERROR, SW_HIDE,
        SW_SHOWNOACTIVATE,
    },
};
use wry::{
    NewWindowResponse, PageLoadEvent, Rect, WebContext, WebView, WebViewBuilder, WebViewExtWindows,
};

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Command {
    Open {
        id: u32,
        url: String,
    },
    Close {
        id: u32,
    },
    Position {
        tiles: Vec<Placement>,
        dim: u8,
        local_audio: bool,
        audio_mode: AudioMode,
    },
    Presentation {
        action: PresentationAction,
    },
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
enum PresentationAction {
    Fullscreen,
    VideosOnly,
    ShowControls,
    Sync,
}

#[derive(Clone, Copy, Default)]
struct Presentation {
    fullscreen: bool,
    videos_only: bool,
}

#[derive(Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum AudioMode {
    Hover,
    Dim,
    All,
}

#[derive(Deserialize)]
struct Placement {
    id: u32,
    bounds: Bounds,
    hover: Bounds,
}

#[derive(Clone, Copy, PartialEq, Eq, Deserialize)]
struct Bounds {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

impl Bounds {
    fn rect(self) -> Rect {
        Rect {
            position: PhysicalPosition::new(self.x, self.y).into(),
            size: PhysicalSize::new(self.width, self.height).into(),
        }
    }

    fn contains(self, point: POINT) -> bool {
        let x = i64::from(point.x) - i64::from(self.x);
        let y = i64::from(point.y) - i64::from(self.y);
        (0..i64::from(self.width)).contains(&x) && (0..i64::from(self.height)).contains(&y)
    }
}

enum DesktopEvent {
    Command(Command),
    Presentation(PresentationAction),
    Navigate { id: u32, url: String },
    Loaded { id: u32 },
}

struct Site {
    view: WebView,
    audio: ICoreWebView2_8,
    muted: bool,
    bounds: Option<Bounds>,
    hover: Option<Bounds>,
    brightness: Option<u8>,
}

impl Site {
    fn position(&mut self, bounds: Option<Bounds>) {
        if self.bounds == bounds {
            return;
        }
        if let Some(bounds) = bounds {
            let _ = self.view.set_bounds(bounds.rect());
        }
        if self.bounds.is_some() != bounds.is_some() {
            let visible = bounds.is_some();
            unsafe {
                ShowWindow(
                    self.view.hwnd().0.cast(),
                    if visible { SW_SHOWNOACTIVATE } else { SW_HIDE },
                );
                let _ = self.view.controller().SetIsVisible(visible);
            }
        }
        self.bounds = bounds;
    }

    fn mute(&mut self, muted: bool) {
        if self.muted != muted && unsafe { self.audio.SetIsMuted(muted) }.is_ok() {
            self.muted = muted;
        }
    }

    fn dim(&mut self, percent: u8) {
        if self.brightness == Some(percent) {
            return;
        }
        let _ = self.view.evaluate_script(&format!(r#"(() => {{
            const previous = window.moloViewDimSheet;
            const sheets = document.adoptedStyleSheets.filter(sheet => sheet !== previous);
            if ({percent} < 100) {{
                const sheet = new CSSStyleSheet();
                sheet.replaceSync(':root:not(:has(:fullscreen)), :fullscreen {{ filter: brightness({percent}%); }}');
                sheets.push(sheet);
                window.moloViewDimSheet = sheet;
            }}
            document.adoptedStyleSheets = sheets;
        }})()"#));
        self.brightness = Some(percent);
    }
}

fn outside_workspace(url: &str, workspace: &url::Url) -> bool {
    web_url(url).is_some_and(|url| url.origin() != workspace.origin())
}

fn create_site(
    window: &Window,
    context: &mut WebContext,
    proxy: EventLoopProxy<DesktopEvent>,
    workspace: url::Url,
    id: u32,
    url: &str,
) -> Result<Site, Box<dyn Error>> {
    let popup_origin = workspace.clone();
    let page_events = proxy.clone();
    let view = WebViewBuilder::new_with_web_context(context)
        .with_url(url)
        .with_focused(false)
        .with_visible(false)
        .with_navigation_handler(move |url| outside_workspace(&url, &workspace))
        .with_on_page_load_handler(move |event, _| {
            if matches!(event, PageLoadEvent::Finished) {
                let _ = page_events.send_event(DesktopEvent::Loaded { id });
            }
        })
        .with_new_window_req_handler(move |url, _| {
            if outside_workspace(&url, &popup_origin) {
                let _ = proxy.send_event(DesktopEvent::Navigate { id, url });
            }
            NewWindowResponse::Deny
        })
        .build_as_child(window)?;
    let audio: ICoreWebView2_8 = view.webview().cast()?;
    unsafe { audio.SetIsMuted(true)? };
    Ok(Site {
        view,
        audio,
        muted: true,
        bounds: None,
        hover: None,
        brightness: None,
    })
}

fn pointer(window: &Window) -> Option<POINT> {
    let hwnd = window.hwnd() as HWND;
    let mut point = POINT::default();
    unsafe {
        (GetForegroundWindow() == hwnd
            && GetCursorPos(&mut point) != 0
            && ScreenToClient(hwnd, &mut point) != 0)
            .then_some(point)
    }
}

fn notify(view: &WebView, name: &str, id: Option<u32>) {
    let detail = id.map_or_else(|| "null".to_owned(), |id| id.to_string());
    let _ = view.evaluate_script(&format!(
        "window.dispatchEvent(new CustomEvent('{name}', {{detail:{detail}}}))"
    ));
}

fn presentation_shortcuts(
    view: &WebView,
    events: EventLoopProxy<DesktopEvent>,
    presentation: Rc<Cell<Presentation>>,
) -> windows_core::Result<()> {
    const VK_ESCAPE: u32 = 0x1b;
    const VK_F11: u32 = 0x7a;
    let handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else {
            return Ok(());
        };
        let mut key = 0;
        let mut kind = COREWEBVIEW2_KEY_EVENT_KIND::default();
        let mut status = COREWEBVIEW2_PHYSICAL_KEY_STATUS::default();
        unsafe {
            args.VirtualKey(&mut key)?;
            args.KeyEventKind(&mut kind)?;
            args.PhysicalKeyStatus(&mut status)?;
        }
        let action = match key {
            VK_F11 => PresentationAction::Fullscreen,
            VK_ESCAPE if presentation.get().videos_only => PresentationAction::ShowControls,
            _ => return Ok(()),
        };
        unsafe { args.SetHandled(true)? };
        if kind == COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN && !status.WasKeyDown.as_bool() {
            let _ = events.send_event(DesktopEvent::Presentation(action));
        }
        Ok(())
    }));
    unsafe {
        view.controller()
            .add_AcceleratorKeyPressed(&handler, &mut 0)
    }
}

fn update_presentation(
    state: &Cell<Presentation>,
    window: &Window,
    app: &WebView,
    action: PresentationAction,
) {
    let previous = state.get();
    let mut next = previous;
    match action {
        PresentationAction::Fullscreen => next.fullscreen = !next.fullscreen,
        PresentationAction::VideosOnly => next.videos_only = !next.videos_only,
        PresentationAction::ShowControls => next.videos_only = false,
        PresentationAction::Sync => {}
    }
    state.set(next);
    if next.fullscreen != previous.fullscreen {
        window.set_fullscreen(next.fullscreen.then_some(Fullscreen::Borderless(None)));
    }
    if !next.fullscreen && (next.videos_only != previous.videos_only || previous.fullscreen) {
        window.set_decorations(!next.videos_only);
    }
    let _ = app.evaluate_script(&format!(
        "window.dispatchEvent(new CustomEvent('molo-presentation', {{detail:{{fullscreen:{}, videosOnly:{}}}}}))",
        next.fullscreen, next.videos_only,
    ));
}

pub fn workspace_route() -> Result<String, Box<dyn Error>> {
    let mut random = [0u8; 16];
    let status = unsafe {
        BCryptGenRandom(
            null_mut(),
            random.as_mut_ptr(),
            random.len() as u32,
            BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        )
    };
    if status != 0 {
        return Err("Could not initialize the desktop workspace.".into());
    }
    let mut route = String::from("/workspace/");
    for byte in random {
        write!(&mut route, "{byte:02x}")?;
    }
    Ok(route)
}

pub fn show_error(message: &str) {
    let wide = |value: &str| {
        value
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect::<Vec<_>>()
    };
    unsafe {
        MessageBoxW(
            null_mut(),
            wide(message).as_ptr(),
            wide("Molo View").as_ptr(),
            MB_ICONERROR,
        );
    }
}

pub fn run(address: &str) -> Result<(), Box<dyn Error>> {
    let workspace = url::Url::parse(address)?;
    let profile =
        PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("LOCALAPPDATA is unavailable")?)
            .join("Molo View");
    let mut context = WebContext::new(Some(profile.join("Workspace")));
    let event_loop = EventLoopBuilder::<DesktopEvent>::with_user_event().build();
    let events = event_loop.create_proxy();
    let icon = Icon::from_resource(1, None).ok();
    let window = WindowBuilder::new()
        .with_title("Molo View")
        .with_window_icon(icon.clone())
        .with_taskbar_icon(icon)
        .with_inner_size(LogicalSize::new(1280, 800))
        .with_min_inner_size(LogicalSize::new(330, 400))
        .build(&event_loop)?;
    let app_url = workspace.clone();
    let ipc_url = app_url.clone();
    let ipc_events = events.clone();
    let app = WebViewBuilder::new_with_web_context(&mut context)
        .with_url(address)
        .with_background_color((24, 26, 22, 255))
        .with_navigation_handler(move |url| web_url(&url).as_ref() == Some(&app_url))
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_ipc_handler(move |request| {
            if web_url(&request.uri().to_string()).as_ref() == Some(&ipc_url) {
                if let Ok(command) = serde_json::from_str(request.body()) {
                    let _ = ipc_events.send_event(DesktopEvent::Command(command));
                }
            }
        })
        .build(&window)?;
    let presentation = Rc::new(Cell::new(Presentation::default()));
    presentation_shortcuts(&app, events.clone(), presentation.clone())?;

    let mut sites: HashMap<u32, Site> = HashMap::new();
    let mut hovered = None;
    let mut inactive_opacity = 100;
    let mut local_audio_active = false;
    let mut audio_mode = AudioMode::Hover;
    event_loop.run(move |event, _, control| {
        *control = if sites.is_empty() {
            ControlFlow::Wait
        } else {
            ControlFlow::WaitUntil(Instant::now() + Duration::from_millis(30))
        };
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                sites.clear();
                *control = ControlFlow::Exit;
            }
            Event::UserEvent(DesktopEvent::Command(Command::Presentation { action }))
            | Event::UserEvent(DesktopEvent::Presentation(action)) => {
                update_presentation(&presentation, &window, &app, action);
            }
            Event::UserEvent(DesktopEvent::Command(Command::Open { id, url })) => {
                if sites.len() < crate::MAX_TILES && outside_workspace(&url, &workspace) {
                    match create_site(
                        &window,
                        &mut context,
                        events.clone(),
                        workspace.clone(),
                        id,
                        &url,
                    )
                    .and_then(|site| {
                        presentation_shortcuts(&site.view, events.clone(), presentation.clone())?;
                        Ok(site)
                    }) {
                        Ok(site) => {
                            sites.insert(id, site);
                            *control = ControlFlow::WaitUntil(Instant::now());
                        }
                        Err(_) => notify(&app, "molo-site-error", Some(id)),
                    }
                } else {
                    notify(&app, "molo-site-error", Some(id));
                }
            }
            Event::UserEvent(DesktopEvent::Command(Command::Close { id })) => {
                sites.remove(&id);
            }
            Event::UserEvent(DesktopEvent::Command(Command::Position {
                tiles,
                dim,
                local_audio,
                audio_mode: mode,
            })) => {
                inactive_opacity = dim.clamp(20, 100);
                local_audio_active = local_audio;
                audio_mode = mode;
                for (&id, site) in &mut sites {
                    let placement = tiles.iter().find(|tile| tile.id == id);
                    site.position(placement.map(|tile| tile.bounds));
                    site.hover = placement.map(|tile| tile.hover);
                }
            }
            Event::UserEvent(DesktopEvent::Navigate { id, url }) => {
                if let Some(site) = sites.get(&id) {
                    let _ = site.view.load_url(&url);
                }
            }
            Event::UserEvent(DesktopEvent::Loaded { id }) => {
                if let Some(site) = sites.get_mut(&id) {
                    site.brightness = None;
                }
            }
            _ => {}
        }
        if sites.is_empty() && hovered.is_none() {
            return;
        }
        let next = pointer(&window).and_then(|point| {
            sites.iter().find_map(|(&id, site)| {
                site.hover
                    .filter(|bounds| bounds.contains(point))
                    .map(|_| id)
            })
        });
        if next != hovered {
            hovered = next;
            notify(&app, "molo-site-hover", hovered);
        }
        if audio_mode != AudioMode::All {
            for (&id, site) in &mut sites {
                if hovered != Some(id) {
                    site.mute(true);
                }
            }
        }
        for (&id, site) in &mut sites {
            if audio_mode == AudioMode::All || hovered == Some(id) {
                site.mute(false);
            }
            let dim = audio_mode == AudioMode::Dim
                && site.bounds.is_some()
                && (hovered.is_some() || local_audio_active)
                && hovered != Some(id);
            site.dim(if dim { inactive_opacity } else { 100 });
        }
    });
}
