use crate::web_url;
use axum::{
    extract::{Json, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::get,
    Router,
};
use serde::Deserialize;
use serde_json::Value;
use std::{
    collections::HashMap,
    error::Error,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tao::{
    dpi::{LogicalSize, PhysicalPosition, PhysicalSize},
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy},
    platform::windows::{IconExtWindows, WindowBuilderExtWindows, WindowExtWindows},
    window::{Icon, Window, WindowBuilder},
};
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_8;
use windows_core::Interface;
use windows_sys::Win32::{
    Foundation::{HWND, POINT},
    Graphics::Gdi::ScreenToClient,
    UI::WindowsAndMessaging::{GetCursorPos, GetForegroundWindow},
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
    },
    ImportEdgeLayouts {
        token: String,
    },
}

#[derive(Clone, Default)]
pub struct LayoutTransfer(Arc<Mutex<Option<TransferRequest>>>);

struct TransferRequest {
    token: String,
    deadline: Instant,
    layouts: Option<Value>,
}

impl LayoutTransfer {
    pub fn router(&self) -> Router {
        Router::new()
            .route("/edge-layouts", get(receive_layouts).post(send_layouts))
            .with_state(self.clone())
    }

    fn open_edge(&self, workspace: &url::Url, token: String) -> std::io::Result<()> {
        let mut url = workspace.clone();
        url.set_fragment(Some(&format!("molo-layout-transfer={token}")));
        *self.0.lock().unwrap() = Some(TransferRequest {
            token,
            deadline: Instant::now() + Duration::from_secs(120),
            layouts: None,
        });
        std::process::Command::new("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
            .arg(format!("--app={url}"))
            .spawn()?;
        Ok(())
    }
}

fn matches_transfer(request: &TransferRequest, headers: &HeaderMap) -> bool {
    Instant::now() < request.deadline
        && headers
            .get("x-molo-transfer")
            .and_then(|header| header.to_str().ok())
            == Some(&request.token)
}

async fn send_layouts(
    State(transfer): State<LayoutTransfer>,
    headers: HeaderMap,
    Json(layouts): Json<Vec<Value>>,
) -> StatusCode {
    let mut transfer = transfer.0.lock().unwrap();
    let Some(request) = transfer
        .as_mut()
        .filter(|request| matches_transfer(request, &headers))
    else {
        return StatusCode::FORBIDDEN;
    };
    if request.layouts.is_some() {
        return StatusCode::CONFLICT;
    }
    request.layouts = Some(Value::Array(layouts));
    StatusCode::NO_CONTENT
}

async fn receive_layouts(
    State(transfer): State<LayoutTransfer>,
    headers: HeaderMap,
) -> axum::response::Response {
    let mut transfer = transfer.0.lock().unwrap();
    let Some(request) = transfer
        .as_mut()
        .filter(|request| matches_transfer(request, &headers))
    else {
        return StatusCode::FORBIDDEN.into_response();
    };
    if let Some(layouts) = request.layouts.take() {
        *transfer = None;
        return Json(layouts).into_response();
    }
    StatusCode::NO_CONTENT.into_response()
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
    Navigate { id: u32, url: String },
    Loaded { id: u32 },
}

struct Site {
    view: WebView,
    audio: ICoreWebView2_8,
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
        let _ = self.view.set_visible(bounds.is_some());
        self.bounds = bounds;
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
        bounds: None,
        hover: None,
        brightness: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn layouts_transfer_requires_the_current_token_before_expiry() {
        let mut request = TransferRequest {
            token: "test-token".into(),
            deadline: Instant::now() + Duration::from_secs(2),
            layouts: None,
        };
        let mut headers = HeaderMap::new();
        assert!(!matches_transfer(&request, &headers));
        headers.insert("x-molo-transfer", "other-token".parse().unwrap());
        assert!(!matches_transfer(&request, &headers));
        headers.insert("x-molo-transfer", "test-token".parse().unwrap());
        assert!(matches_transfer(&request, &headers));
        request.deadline = Instant::now();
        assert!(!matches_transfer(&request, &headers));
    }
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

pub fn run(origin: &str, transfer: LayoutTransfer) -> Result<(), Box<dyn Error>> {
    let workspace = url::Url::parse(origin)?;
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
    let app_origin = workspace.origin();
    let ipc_origin = app_origin.clone();
    let ipc_events = events.clone();
    let app = WebViewBuilder::new_with_web_context(&mut context)
        .with_url(origin)
        .with_background_color((24, 26, 22, 255))
        .with_initialization_script("window.moloDesktop = true")
        .with_navigation_handler(move |url| {
            web_url(&url).is_some_and(|url| url.origin() == app_origin)
        })
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_ipc_handler(move |request| {
            if web_url(&request.uri().to_string()).is_some_and(|url| url.origin() == ipc_origin) {
                if let Ok(command) = serde_json::from_str(request.body()) {
                    let _ = ipc_events.send_event(DesktopEvent::Command(command));
                }
            }
        })
        .build(&window)?;

    let mut sites: HashMap<u32, Site> = HashMap::new();
    let mut hovered = None;
    let mut inactive_opacity = 100;
    let mut local_audio_active = false;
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
            Event::UserEvent(DesktopEvent::Command(Command::Open { id, url })) => {
                if sites.len() < crate::MAX_TILES && outside_workspace(&url, &workspace) {
                    match create_site(
                        &window,
                        &mut context,
                        events.clone(),
                        workspace.clone(),
                        id,
                        &url,
                    ) {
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
            Event::UserEvent(DesktopEvent::Command(Command::ImportEdgeLayouts { token })) => {
                if token.len() == 36
                    && token
                        .bytes()
                        .all(|byte| byte.is_ascii_hexdigit() || byte == b'-')
                    && transfer.open_edge(&workspace, token).is_err()
                {
                    notify(&app, "molo-import-error", None);
                }
            }
            Event::UserEvent(DesktopEvent::Command(Command::Position {
                tiles,
                dim,
                local_audio,
            })) => {
                inactive_opacity = dim.clamp(20, 100);
                local_audio_active = local_audio;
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
            if let Some(old) = hovered.and_then(|id| sites.get(&id)) {
                let _ = unsafe { old.audio.SetIsMuted(true) };
            }
            if let Some(new) = next.and_then(|id| sites.get(&id)) {
                let _ = unsafe { new.audio.SetIsMuted(false) };
            }
            hovered = next;
            notify(&app, "molo-site-hover", hovered);
        }
        for (&id, site) in &mut sites {
            let dim = site.bounds.is_some()
                && (hovered.is_some() || local_audio_active)
                && hovered != Some(id);
            site.dim(if dim { inactive_opacity } else { 100 });
        }
    });
}
