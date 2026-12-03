use crate::{web_url, workspace_response};
use serde::{Deserialize, Serialize};
use std::{
    cell::{Cell, RefCell},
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
    platform::windows::{
        EventLoopBuilderExtWindows, IconExtWindows, WindowBuilderExtWindows, WindowExtWindows,
    },
    window::{Fullscreen, Icon, Window, WindowBuilder},
};
use webview2_com::{
    take_pwstr, AcceleratorKeyPressedEventHandler, WebResourceRequestedEventHandler,
    Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_22, ICoreWebView2_8, COREWEBVIEW2_KEY_EVENT_KIND,
        COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN, COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN,
        COREWEBVIEW2_PHYSICAL_KEY_STATUS, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
        COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
    },
};
use windows::Win32::UI::Shell::SHCreateMemStream;
use windows_core::{Interface, HSTRING, PWSTR};
use windows_sys::Win32::{
    Foundation::{HWND, POINT},
    Graphics::Gdi::ScreenToClient,
    Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG},
    UI::Input::KeyboardAndMouse::{
        EnableWindow, RegisterHotKey, UnregisterHotKey, MOD_NOREPEAT, VK_ESCAPE,
    },
    UI::WindowsAndMessaging::{
        GetCursorPos, GetForegroundWindow, MessageBoxW, ShowWindow, MB_ICONERROR, MSG, SW_HIDE,
        SW_SHOWNOACTIVATE, WM_HOTKEY,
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
    SitePlayback {
        playing: bool,
    },
    Position {
        tiles: Vec<Placement>,
        dim: u8,
        local_audio: bool,
        audio_mode: AudioMode,
        audio_only: bool,
        center_hover: bool,
        center_audio: Option<u32>,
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
    Hide,
    Sync,
}

#[derive(Clone, Copy, Default)]
struct Presentation {
    fullscreen: bool,
    videos_only: bool,
    hidden: bool,
}

const SHOW_HOTKEY: i32 = 1;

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
    framing: Option<Framing>,
}

#[derive(Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize)]
struct Framing {
    top: u8,
    right: u8,
    bottom: u8,
    left: u8,
    stretch: bool,
}

#[derive(Deserialize)]
struct SiteShortcut {
    token: String,
    key: char,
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
    ShowWindow,
    Navigate { id: u32, url: String },
    Loaded { id: u32 },
    ToggleHoverAudio,
    ToggleAudioMode,
    TogglePlayback,
}

struct Site {
    view: WebView,
    audio: ICoreWebView2_8,
    muted: bool,
    input_enabled: bool,
    bounds: Option<Bounds>,
    hover: Option<Bounds>,
    brightness: Option<u8>,
    framing: Option<Framing>,
}

impl Site {
    fn set_input(&mut self, enabled: bool) {
        if self.input_enabled != enabled {
            unsafe {
                EnableWindow(self.view.hwnd().0.cast(), enabled.into());
            }
            self.input_enabled = enabled;
        }
    }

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

    fn apply_framing(&self) {
        if let Ok(framing) = serde_json::to_string(&self.framing) {
            let _ = self.view.evaluate_script(&format!(
                "window.postMessage({{type:'molo-view-video-framing',framing:{framing}}}, '*')"
            ));
        }
    }

    fn set_framing(&mut self, framing: Option<Framing>) {
        if self.framing != framing {
            self.framing = framing;
            self.apply_framing();
        }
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
    let resource_origin = workspace.clone();
    let page_events = proxy.clone();
    let shortcut_events = proxy.clone();
    // Only the injected listener knows this capability. Site pages do not get the workspace bridge.
    let shortcut_token = random_token()?;
    let site_script = format!(
        "({})('{shortcut_token}');",
        include_str!("../ui/site-view.js")
    );
    let view = WebViewBuilder::new_with_web_context(context)
        .with_focused(false)
        .with_visible(false)
        .with_initialization_script(site_script)
        .with_ipc_handler(move |message| {
            let Ok(shortcut) = serde_json::from_str::<SiteShortcut>(message.body()) else {
                return;
            };
            if shortcut.token != shortcut_token {
                return;
            }
            let event = match shortcut.key {
                'f' => DesktopEvent::Presentation(PresentationAction::Fullscreen),
                'v' => DesktopEvent::Presentation(PresentationAction::VideosOnly),
                'h' => DesktopEvent::ToggleHoverAudio,
                'm' => DesktopEvent::ToggleAudioMode,
                ' ' => DesktopEvent::TogglePlayback,
                _ => return,
            };
            let _ = shortcut_events.send_event(event);
        })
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
    intercept_workspace(&view, &resource_origin, None)?;
    view.load_url(url)?;
    let audio: ICoreWebView2_8 = view.webview().cast()?;
    unsafe { audio.SetIsMuted(true)? };
    Ok(Site {
        view,
        audio,
        muted: true,
        input_enabled: true,
        bounds: None,
        hover: None,
        brightness: None,
        framing: None,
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
) -> windows_core::Result<()> {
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
        if key != u32::from(VK_ESCAPE) {
            return Ok(());
        }
        unsafe { args.SetHandled(true)? };
        if matches!(
            kind,
            COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN | COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN
        ) && !status.WasKeyDown.as_bool()
        {
            let _ = events.send_event(DesktopEvent::Presentation(PresentationAction::Hide));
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
        PresentationAction::Hide => return,
        PresentationAction::Sync => {}
    }
    state.set(next);
    if next.fullscreen != previous.fullscreen {
        window.set_fullscreen(next.fullscreen.then_some(Fullscreen::Borderless(None)));
    }
    if !next.fullscreen && (next.videos_only != previous.videos_only || previous.fullscreen) {
        window.set_decorations(!next.videos_only);
    }
    publish_presentation(app, next);
}

fn publish_presentation(app: &WebView, state: Presentation) {
    let _ = app.evaluate_script(&format!(
        "window.dispatchEvent(new CustomEvent('molo-presentation', {{detail:{{fullscreen:{}, videosOnly:{}, hidden:{}}}}}))",
        state.fullscreen, state.videos_only, state.hidden,
    ));
}

fn random_token() -> Result<String, Box<dyn Error>> {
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
    let mut token = String::with_capacity(32);
    for byte in random {
        write!(&mut token, "{byte:02x}")?;
    }
    Ok(token)
}

pub fn workspace_route() -> Result<String, Box<dyn Error>> {
    Ok(format!("/workspace/{}", random_token()?))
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

fn intercept_workspace(
    view: &WebView,
    workspace: &url::Url,
    layout: Option<Vec<u8>>,
) -> windows_core::Result<()> {
    let webview = view.webview();
    let origin = workspace.origin();
    let filter = HSTRING::from(format!("{}/*", origin.ascii_serialization()));
    let prefix = workspace.path().to_owned();
    let environment = view.environment();
    unsafe {
        if let Ok(webview) = webview.cast::<ICoreWebView2_22>() {
            webview.AddWebResourceRequestedFilterWithRequestSourceKinds(
                &filter,
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
            )?;
        } else {
            webview.AddWebResourceRequestedFilter(&filter, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?;
        }
        webview.add_WebResourceRequested(
            &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else {
                    return Ok(());
                };
                let request = args.Request()?;
                let mut uri = PWSTR::null();
                request.Uri(&mut uri)?;
                let uri = take_pwstr(uri);
                let url = web_url(&uri).filter(|url| url.origin() == origin);
                let mut method = PWSTR::null();
                request.Method(&mut method)?;
                let method = take_pwstr(method);
                let headers = request.Headers()?;
                let header = HSTRING::from("Range");
                let mut range = PWSTR::null();
                let mut has_range = Default::default();
                headers.Contains(&header, &mut has_range)?;
                if has_range.as_bool() {
                    headers.GetHeader(&header, &mut range)?;
                }
                let range = (!range.is_null()).then(|| take_pwstr(range));
                // Only the main WebView receives app content. Website frames get a local 404.
                let path = layout
                    .as_ref()
                    .and(url.as_ref())
                    .and_then(|url| url.path().strip_prefix(&prefix));
                let response = workspace_response(
                    path,
                    &method,
                    range.as_deref(),
                    layout.as_deref().unwrap_or_default(),
                );
                let mut headers = String::new();
                for (name, value) in response.headers() {
                    if let Ok(value) = value.to_str() {
                        let _ = writeln!(headers, "{name}: {value}\r");
                    }
                }
                let status = response.status();
                let body = response.body();
                let stream = if body.is_empty() {
                    None
                } else {
                    Some(SHCreateMemStream(Some(body)).ok_or_else(windows_core::Error::from_thread)?)
                };
                let response = environment.CreateWebResourceResponse(
                    stream.as_ref(),
                    i32::from(status.as_u16()),
                    &HSTRING::from(status.canonical_reason().unwrap_or("")),
                    &HSTRING::from(headers),
                )?;
                args.SetResponse(&response)
            })),
            &mut 0,
        )
    }
}

pub fn run(address: &str, layout: Vec<u8>) -> Result<(), Box<dyn Error>> {
    let workspace = url::Url::parse(address)?;
    let profile =
        PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("LOCALAPPDATA is unavailable")?)
            .join("Molo View");
    let mut context = WebContext::new(Some(profile.join("Workspace")));
    let shortcut_events = Rc::new(RefCell::new(None::<EventLoopProxy<DesktopEvent>>));
    let hook = shortcut_events.clone();
    let mut event_loop = EventLoopBuilder::<DesktopEvent>::with_user_event();
    event_loop.with_msg_hook(move |message| {
        let message = unsafe { &*message.cast::<MSG>() };
        if message.message == WM_HOTKEY
            && message.wParam == SHOW_HOTKEY as usize
            && (message.lParam as usize >> 16) == usize::from(VK_ESCAPE)
        {
            if let Some(events) = hook.borrow().as_ref() {
                let _ = events.send_event(DesktopEvent::ShowWindow);
            }
            return true;
        }
        false
    });
    let event_loop = event_loop.build();
    let events = event_loop.create_proxy();
    shortcut_events.replace(Some(events.clone()));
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
    intercept_workspace(&app, &workspace, Some(layout))?;
    app.load_url(address)?;
    let main_audio: ICoreWebView2_8 = app.webview().cast()?;
    let presentation = Cell::new(Presentation::default());
    presentation_shortcuts(&app, events.clone())?;

    let mut sites: HashMap<u32, Site> = HashMap::new();
    let mut hovered = None;
    let mut inactive_opacity = 100;
    let mut local_audio_active = false;
    let mut audio_mode = AudioMode::Hover;
    let mut audio_only = true;
    let mut center_hover = false;
    let mut center_audio = None;
    let mut reported_pointer = None;
    let mut restore_audio = false;
    event_loop.run(move |event, _, control| {
        let hwnd = window.hwnd() as HWND;
        *control = if (sites.is_empty() && !center_hover) || presentation.get().hidden {
            ControlFlow::Wait
        } else {
            ControlFlow::WaitUntil(Instant::now() + Duration::from_millis(30))
        };
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                if presentation.get().hidden {
                    unsafe { UnregisterHotKey(hwnd, SHOW_HOTKEY); }
                }
                sites.clear();
                *control = ControlFlow::Exit;
            }
            Event::UserEvent(DesktopEvent::Command(Command::Presentation { action }))
            | Event::UserEvent(DesktopEvent::Presentation(action)) => {
                if matches!(action, PresentationAction::Hide) {
                    let mut state = presentation.get();
                    if !state.hidden {
                        if unsafe { RegisterHotKey(hwnd, SHOW_HOTKEY, MOD_NOREPEAT, VK_ESCAPE.into()) } == 0 {
                            show_error("Escape is already reserved by another app. Molo View will stay visible.");
                            return;
                        }
                        state.hidden = true;
                        presentation.set(state);
                        let _ = unsafe { main_audio.SetIsMuted(true) };
                        hovered = None;
                        reported_pointer = None;
                        local_audio_active = false;
                        for site in sites.values_mut() {
                            site.mute(true);
                            site.hover = None;
                            site.position(None);
                        }
                        publish_presentation(&app, state);
                        window.set_visible(false);
                        *control = ControlFlow::Wait;
                    }
                } else {
                    update_presentation(&presentation, &window, &app, action);
                }
            }
            Event::UserEvent(DesktopEvent::ShowWindow) => {
                let mut state = presentation.get();
                if state.hidden {
                    unsafe { UnregisterHotKey(hwnd, SHOW_HOTKEY); }
                    state.hidden = false;
                    presentation.set(state);
                    // Show the window in response to the OS hotkey so Windows permits activation.
                    window.set_visible(true);
                    window.set_focus();
                    restore_audio = true;
                    publish_presentation(&app, state);
                }
            }
            Event::UserEvent(DesktopEvent::Command(Command::Open { id, url })) => {
                if outside_workspace(&url, &workspace) {
                    match create_site(
                        &window,
                        &mut context,
                        events.clone(),
                        workspace.clone(),
                        id,
                        &url,
                    )
                    .and_then(|site| {
                        presentation_shortcuts(&site.view, events.clone())?;
                        Ok(site)
                    }) {
                        Ok(mut site) => {
                            site.set_input(!audio_only);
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
            Event::UserEvent(DesktopEvent::ToggleHoverAudio) => {
                notify(&app, "molo-toggle-hover-audio", None);
            }
            Event::UserEvent(DesktopEvent::ToggleAudioMode) => {
                notify(&app, "molo-toggle-audio-mode", None);
            }
            Event::UserEvent(DesktopEvent::TogglePlayback) => {
                notify(&app, "molo-toggle-playback", None);
            }
            Event::UserEvent(DesktopEvent::Command(Command::SitePlayback { playing })) => {
                for site in sites.values() {
                    let _ = site.view.evaluate_script(&format!(
                        "window.postMessage({{type:'molo-view-site-playback',playing:{playing}}}, '*')"
                    ));
                }
            }
            Event::UserEvent(DesktopEvent::Command(Command::Position {
                tiles,
                dim,
                local_audio,
                audio_mode: mode,
                audio_only: passive,
                center_hover: center_mode,
                center_audio: center_source,
            })) => {
                inactive_opacity = dim.clamp(20, 100);
                local_audio_active = local_audio;
                audio_mode = mode;
                audio_only = passive;
                if center_mode && !center_hover && !presentation.get().hidden {
                    *control = ControlFlow::Poll;
                }
                center_hover = center_mode;
                center_audio = center_source;
                if restore_audio && !presentation.get().hidden {
                    let _ = unsafe { main_audio.SetIsMuted(false) };
                    restore_audio = false;
                }
                for (&id, site) in &mut sites {
                    let placement = (!presentation.get().hidden)
                        .then(|| tiles.iter().find(|tile| tile.id == id)).flatten();
                    site.set_input(!audio_only);
                    site.position(placement.map(|tile| tile.bounds));
                    site.hover = placement.map(|tile| tile.hover);
                    if let Some(tile) = placement {
                        site.set_framing(tile.framing);
                    }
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
                    site.apply_framing();
                }
            }
            _ => {}
        }
        if presentation.get().hidden {
            return;
        }
        let point = (center_hover || !sites.is_empty()).then(|| pointer(&window)).flatten();
        let center_pointer = point.filter(|_| center_hover).map(|point| (point.x, point.y));
        if center_pointer != reported_pointer {
            reported_pointer = center_pointer;
            if let Ok(detail) = serde_json::to_string(&center_pointer) {
                let _ = app.evaluate_script(&format!(
                    "dispatchEvent(new CustomEvent('molo-center-pointer', {{detail:{detail}}}))"
                ));
            }
        }
        let next = point.and_then(|point| {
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
        let audio_site = if center_hover { center_audio } else { hovered };
        if audio_mode != AudioMode::All {
            for (&id, site) in &mut sites {
                if audio_site != Some(id) {
                    site.mute(true);
                }
            }
        }
        for (&id, site) in &mut sites {
            if audio_mode == AudioMode::All || audio_site == Some(id) {
                site.mute(false);
            }
            let dim = audio_mode == AudioMode::Dim
                && site.bounds.is_some()
                && (audio_site.is_some() || local_audio_active)
                && audio_site != Some(id);
            site.dim(if dim { inactive_opacity } else { 100 });
        }
    });
}
