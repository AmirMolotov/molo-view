use axum::{
    extract::{Json, Path},
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    routing::get,
    Router,
};
use serde::Serialize;
use std::{error::Error, sync::Arc};
use url::Url;

#[cfg(windows)]
mod desktop;

const MAX_TILES: usize = 9;
const CSP: &str = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; media-src 'self' blob: https: http:; frame-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Layout {
    min_split: i64,
    max_split: i64,
    columns: Vec<i64>,
    max_tiles: usize,
}

fn layout() -> Result<Layout, Box<dyn Error>> {
    let context = rune::Context::with_default_modules()?;
    let mut sources = rune::Sources::new();
    sources.insert(rune::Source::memory(include_str!("layout.rn"))?)?;
    let unit = rune::prepare(&mut sources).with_context(&context).build()?;
    let mut vm = rune::Vm::new(Arc::new(context.runtime()?), Arc::new(unit));
    let mut call = |name, input| -> Result<i64, Box<dyn Error>> {
        Ok(rune::from_value(vm.call([name], (input,))?)?)
    };
    Ok(Layout {
        min_split: call("split", 0_i64)?,
        max_split: call("split", 100_i64)?,
        columns: (0..=MAX_TILES)
            .map(|count| call("columns", count as i64))
            .collect::<Result<_, _>>()?,
        max_tiles: MAX_TILES,
    })
}

#[cfg(any(windows, test))]
fn web_url(value: &str) -> Option<Url> {
    let url = Url::parse(value).ok()?;
    (matches!(url.scheme(), "http" | "https")
        && url.host_str().is_some()
        && url.username().is_empty()
        && url.password().is_none())
    .then_some(url)
}

fn asset(kind: &'static str, body: &'static [u8]) -> impl IntoResponse {
    (
        [
            (header::CONTENT_TYPE, kind),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        body,
    )
}

async fn demo(Path(name): Path<String>, headers: HeaderMap) -> axum::response::Response {
    let bytes: &[u8] = match name.as_str() {
        "surf.mp4" => include_bytes!("../ui/demo/surf.mp4"),
        "second.mp4" => include_bytes!("../ui/demo/second.mp4"),
        "third.mp4" => include_bytes!("../ui/demo/third.mp4"),
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    let length = bytes.len();
    let mut response = asset("video/mp4", bytes).into_response();
    if let Some(range) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        let endpoints = range.strip_prefix("bytes=").and_then(|v| v.split_once('-'));
        if let Some((start, end)) = endpoints {
            let bounds = if start.is_empty() {
                end.parse::<usize>()
                    .ok()
                    .map(|size| (length.saturating_sub(size), length - 1))
            } else {
                let end = if end.is_empty() {
                    Some(length - 1)
                } else {
                    end.parse::<usize>().ok()
                };
                start
                    .parse::<usize>()
                    .ok()
                    .zip(end.map(|end| end.min(length - 1)))
            };
            if let Some((start, end)) = bounds.filter(|(start, end)| start <= end) {
                response = (
                    StatusCode::PARTIAL_CONTENT,
                    [
                        (header::CONTENT_TYPE, "video/mp4"),
                        (
                            header::CONTENT_RANGE,
                            &format!("bytes {start}-{end}/{length}"),
                        ),
                    ],
                    &bytes[start..=end],
                )
                    .into_response();
            } else {
                response = (
                    StatusCode::RANGE_NOT_SATISFIABLE,
                    [(header::CONTENT_RANGE, format!("bytes */{length}"))],
                )
                    .into_response();
            }
        }
    }
    response.headers_mut().insert(
        header::ACCEPT_RANGES,
        header::HeaderValue::from_static("bytes"),
    );
    response
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error>> {
    let layout = layout()?;
    let port = std::env::var("MOLO_PORT").map_or(Ok(43139), |value| value.parse::<u16>())?;
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    let origin = format!("http://{}", listener.local_addr()?);
    let router = Router::new()
        .route(
            "/",
            get(|| async {
                (
                    [
                        (header::CONTENT_SECURITY_POLICY, CSP),
                        (header::REFERRER_POLICY, "strict-origin-when-cross-origin"),
                    ],
                    axum::response::Html(include_str!("../ui/index.html")),
                )
            }),
        )
        .route(
            "/style.css",
            get(|| async { asset("text/css; charset=utf-8", include_bytes!("../ui/style.css")) }),
        )
        .route(
            "/app.js",
            get(|| async {
                asset(
                    "text/javascript; charset=utf-8",
                    include_bytes!("../ui/app.js"),
                )
            }),
        )
        .route("/layout", get(move || async move { Json(layout) }))
        .route("/demo/{name}", get(demo));

    println!("Molo View is ready at {origin}. Press Ctrl+C to stop.");
    #[cfg(windows)]
    if !std::env::args().any(|argument| argument == "--serve") {
        let transfer = desktop::LayoutTransfer::default();
        let router = router.merge(transfer.router());
        tokio::spawn(async move {
            if let Err(error) = axum::serve(listener, router).await {
                eprintln!("{error}");
            }
        });
        return desktop::run(&origin, transfer);
    }
    axum::serve(listener, router).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rune_sets_grid_limits() {
        let result = layout().unwrap();
        assert_eq!((result.min_split, result.max_split), (45, 78));
        assert_eq!(
            (result.columns[1], result.columns[4], result.columns[9]),
            (1, 2, 3)
        );
    }

    #[test]
    fn website_tiles_only_accept_web_links_without_credentials() {
        assert!(web_url("https://example.com/watch").is_some());
        assert!(web_url("https://example:password@example.com").is_none());
        assert!(web_url("file:///movie.mp4").is_none());
    }
}
