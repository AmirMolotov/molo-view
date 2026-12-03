#![cfg_attr(all(windows, not(test)), windows_subsystem = "windows")]

use http::{header, HeaderValue, Response, StatusCode};
use serde::Serialize;
use std::{error::Error, sync::Arc};
use url::Url;

#[cfg(windows)]
mod desktop;

const CSP: &str = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; media-src 'self' blob: https: http:; frame-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Layout {
    columns: Vec<i64>,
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
        // The final entry applies once the automatic layout reaches three columns.
        columns: (0..=5)
            .map(|count| call("columns", count as i64))
            .collect::<Result<_, _>>()?,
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

fn asset<'a>(kind: &'static str, body: &'a [u8]) -> Response<&'a [u8]> {
    let mut response = Response::new(body);
    response
        .headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static(kind));
    response
}

fn demo(name: &str, range: Option<&str>) -> Response<&'static [u8]> {
    let bytes: &[u8] = match name {
        "surf.mp4" => include_bytes!("../ui/demo/surf.mp4"),
        "second.mp4" => include_bytes!("../ui/demo/second.mp4"),
        "third.mp4" => include_bytes!("../ui/demo/third.mp4"),
        _ => return missing(),
    };
    let length = bytes.len();
    let mut response = asset("video/mp4", bytes);
    if let Some((start, end)) = range
        .and_then(|value| value.strip_prefix("bytes="))
        .and_then(|value| value.split_once('-'))
    {
        let bounds = if start.is_empty() {
            end.parse::<usize>()
                .ok()
                .map(|size| (length.saturating_sub(size), length - 1))
        } else {
            let end = if end.is_empty() {
                Some(length - 1)
            } else {
                end.parse::<usize>().ok().map(|end| end.min(length - 1))
            };
            start.parse::<usize>().ok().zip(end)
        };
        let content_range = if let Some((start, end)) = bounds.filter(|(start, end)| start <= end) {
            *response.status_mut() = StatusCode::PARTIAL_CONTENT;
            *response.body_mut() = &bytes[start..=end];
            format!("bytes {start}-{end}/{length}")
        } else {
            *response.status_mut() = StatusCode::RANGE_NOT_SATISFIABLE;
            *response.body_mut() = &[];
            format!("bytes */{length}")
        };
        if let Ok(value) = HeaderValue::from_str(&content_range) {
            response.headers_mut().insert(header::CONTENT_RANGE, value);
        }
    }
    response
        .headers_mut()
        .insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    response
}

fn missing() -> Response<&'static [u8]> {
    let mut response = Response::new(&[][..]);
    *response.status_mut() = StatusCode::NOT_FOUND;
    response
}

fn workspace_response<'a>(
    path: Option<&str>,
    method: &str,
    range: Option<&str>,
    layout: &'a [u8],
) -> Response<&'a [u8]> {
    let mut response = if !matches!(method, "GET" | "HEAD") {
        let mut response = Response::new(&[][..]);
        *response.status_mut() = StatusCode::METHOD_NOT_ALLOWED;
        response
    } else {
        match path {
            Some("") => {
                let mut response = asset(
                    "text/html; charset=utf-8",
                    include_bytes!("../ui/index.html"),
                );
                response.headers_mut().insert(
                    header::REFERRER_POLICY,
                    HeaderValue::from_static("no-referrer"),
                );
                response
            }
            Some("style.css") => {
                asset("text/css; charset=utf-8", include_bytes!("../ui/style.css"))
            }
            Some("app.js") => asset(
                "text/javascript; charset=utf-8",
                include_bytes!("../ui/app.js"),
            ),
            Some("layout") => asset("application/json", layout),
            Some(path) if path.starts_with("demo/") => demo(&path["demo/".len()..], range),
            _ => missing(),
        }
    };
    let length = response.body().len();
    response
        .headers_mut()
        .insert(header::CONTENT_LENGTH, HeaderValue::from(length));
    response.headers_mut().insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(CSP),
    );
    response.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    if method == "HEAD" {
        *response.body_mut() = &[];
    }
    response
}

#[cfg(windows)]
fn run() -> Result<(), Box<dyn Error>> {
    let layout = serde_json::to_vec(&layout()?)?;
    let port = std::env::var("MOLO_PORT").map_or(Ok(43139), |value| value.parse::<u16>())?;
    // Keep the WebView2 storage origin used by previous versions.
    let route = desktop::workspace_route()?;
    let workspace = format!("http://127.0.0.1:{port}{route}/");
    desktop::run(&workspace, layout)
}

#[cfg(windows)]
fn main() {
    if let Err(error) = run() {
        desktop::show_error(&error.to_string());
    }
}

#[cfg(not(windows))]
fn main() {
    eprintln!("Molo View requires Windows.");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rune_sets_grid_limits() {
        let result = layout().unwrap();
        assert_eq!(
            (
                result.columns[1],
                result.columns[4],
                *result.columns.last().unwrap()
            ),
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
