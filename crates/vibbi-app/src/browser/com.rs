//! The `unsafe` COM bridge that runs a CDP method against a live browser webview.
//!
//! This is the only place in vibbi that reaches into `WebView2` through COM. The
//! pure message construction and reply parsing live in
//! [`vibbi_browser::cdp`]; this module takes a built [`CdpCall`], hands it to
//! [`ICoreWebView2::CallDevToolsProtocolMethod`], pumps the `WebView2` message
//! loop until the async reply arrives, and returns the raw JSON string for the
//! caller to parse. All `unsafe` and every Windows type are contained here.
//!
//! The reply is delivered on the webview's UI thread (Tauri's
//! [`Webview::with_webview`] dispatches the closure there), so the blocking
//! message pump runs where `WebView2` posts its completion callback. The result
//! travels back to the async command over a oneshot channel, keeping the async
//! runtime free rather than blocking a worker on a lock.

#[cfg(windows)]
pub(crate) use imp::{call_cdp, call_cdp_all};
#[cfg(not(windows))]
pub(crate) use stub::{call_cdp, call_cdp_all};

#[cfg(windows)]
mod imp {
    use tauri::webview::PlatformWebview;
    use tauri::Webview;
    use vibbi_browser::cdp::CdpCall;
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows::core::HSTRING;

    /// Runs one CDP `call` against `webview` and returns the raw JSON reply.
    ///
    /// # Errors
    /// Returns a message if the webview handle cannot be reached, the COM call
    /// fails, or no reply is delivered.
    pub(crate) async fn call_cdp(webview: Webview, call: CdpCall) -> Result<String, String> {
        let (tx, rx) = tokio::sync::oneshot::channel();
        webview
            .with_webview(move |platform| {
                let _ = tx.send(invoke(&platform, &call));
            })
            .map_err(|e| e.to_string())?;
        rx.await.map_err(|e| e.to_string())?
    }

    /// Runs `calls` against `webview` in order within one UI-thread hop.
    ///
    /// Stops and reports at the first failure; the replies are discarded, as the
    /// input operations (clicks, key events) carry no useful return payload.
    ///
    /// # Errors
    /// Returns a message if the webview handle cannot be reached or any call
    /// fails.
    pub(crate) async fn call_cdp_all(webview: Webview, calls: Vec<CdpCall>) -> Result<(), String> {
        let (tx, rx) = tokio::sync::oneshot::channel();
        webview
            .with_webview(move |platform| {
                let result = calls
                    .iter()
                    .try_for_each(|call| invoke(&platform, call).map(|_| ()));
                let _ = tx.send(result);
            })
            .map_err(|e| e.to_string())?;
        rx.await.map_err(|e| e.to_string())?
    }

    /// Invokes `call` synchronously on the current (UI) thread and returns the
    /// JSON reply, pumping the `WebView2` message loop until it completes.
    ///
    /// Must run on the webview's UI thread; [`call_cdp`] and [`call_cdp_all`]
    /// guarantee that by only calling it inside `with_webview`.
    #[expect(
        unsafe_code,
        reason = "driving WebView2 requires calling its COM interface, which the windows bindings expose as unsafe fns"
    )]
    fn invoke(platform: &PlatformWebview, call: &CdpCall) -> Result<String, String> {
        let controller = platform.controller();
        // SAFETY: `controller` is the live `ICoreWebView2Controller` Tauri vends
        // for this webview; `CoreWebView2` returns its associated core webview.
        let core = unsafe { controller.CoreWebView2() }.map_err(|e| e.to_string())?;

        let method = call.method;
        let params = call.params.clone();
        let (reply_tx, reply_rx) = std::sync::mpsc::channel();

        CallDevToolsProtocolMethodCompletedHandler::wait_for_async_operation(
            Box::new(move |handler| {
                let method = HSTRING::from(method);
                let params = HSTRING::from(params.as_str());
                // SAFETY: `method` and `params` outlive this synchronous call,
                // and `handler` is the completion handler WebView2 retains until
                // it delivers the reply on this thread.
                unsafe { core.CallDevToolsProtocolMethod(&method, &params, &handler) }
                    .map_err(Into::into)
            }),
            Box::new(move |result, reply| {
                result?;
                let _ = reply_tx.send(reply);
                Ok(())
            }),
        )
        .map_err(|e| e.to_string())?;

        reply_rx
            .try_recv()
            .map_err(|_| "CDP call completed without a reply".to_owned())
    }
}

#[cfg(not(windows))]
mod stub {
    use tauri::Webview;
    use vibbi_browser::cdp::CdpCall;

    /// The message returned when the CDP control path is used off Windows.
    fn unsupported() -> String {
        "browser control is only supported on Windows (WebView2)".to_owned()
    }

    /// Stub matching the Windows [`call_cdp`](super::imp::call_cdp) signature.
    ///
    /// # Errors
    /// Always returns an unsupported-platform message.
    pub(crate) async fn call_cdp(webview: Webview, call: CdpCall) -> Result<String, String> {
        let _ = (webview, call);
        Err(unsupported())
    }

    /// Stub matching the Windows [`call_cdp_all`](super::imp::call_cdp_all) signature.
    ///
    /// # Errors
    /// Always returns an unsupported-platform message.
    pub(crate) async fn call_cdp_all(webview: Webview, calls: Vec<CdpCall>) -> Result<(), String> {
        let _ = (webview, calls);
        Err(unsupported())
    }
}
