use anyhow::Context;
use gpui_kit::{AppContext, TaskExt, WindowOptions};
use tracing_subscriber::util::SubscriberInitExt;
use wuwakit_desktop::{config, logging, paths::Paths, runtime::AppRuntime, window::MainWindow};

fn main() -> anyhow::Result<()> {
    let local = dirs::data_local_dir().context("Cannot locate local data folder")?;
    let paths = Paths::acquire(&local)?;
    let (config, filter) = config::load()?;
    let (subscriber, _guard) = logging::subscriber(&paths.data.join("logs"), filter)?;
    // Also forwards the `log` crate, which GPUI reports its errors through.
    subscriber.try_init()?;
    let runtime = AppRuntime(tokio::runtime::Runtime::new()?);
    let startup = paths.clone();
    let base = config.sync_base.clone();
    runtime.0.spawn(async move {
        if startup.patch_data(base.as_ref()).await.is_err() {
            tracing::warn!("No verified patch data available");
        }
    });
    gpui_kit::application()
        .with_assets(gpui_kit::assets::Assets)
        .run(move |cx| {
            gpui_kit::init(cx);
            cx.set_global(paths);
            cx.set_global(config);
            cx.set_global(runtime);
            gpui_kit::open_window(WindowOptions::default(), cx, |_, cx| cx.new(|_| MainWindow))
                .detach_and_log_err(cx);
        });
    Ok(())
}
