use gpui_kit::{Context, Global, Task};
use tokio::{runtime::Runtime, task::JoinError};

pub struct AppRuntime(pub Runtime);
impl Global for AppRuntime {}

/// Poll network futures on Tokio and apply their results on GPUI while the view lives.
pub fn spawn<T: 'static, R: Send + 'static>(
    cx: &Context<T>,
    work: impl Future<Output = R> + Send + 'static,
    apply: impl FnOnce(&mut T, Result<R, JoinError>, &mut Context<T>) + 'static,
) -> Task<()> {
    let job = cx.global::<AppRuntime>().0.spawn(work);
    cx.spawn(async move |entity, cx| {
        let result = job.await;
        let _ = entity.update(cx, |state, cx| {
            apply(state, result, cx);
            cx.notify();
        });
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui_kit::{AppContext, TestAppContext};

    #[gpui_kit::test]
    async fn tokio_updates_entity(cx: &mut TestAppContext) {
        cx.executor().allow_parking();
        cx.update(|cx| cx.set_global(AppRuntime(Runtime::new().unwrap())));
        let entity = cx.new(|_| false);
        let ui = std::thread::current().id();
        entity
            .update(cx, |_, cx| {
                spawn(
                    cx,
                    async {
                        tokio::time::sleep(std::time::Duration::from_millis(1)).await;
                        std::thread::current().id()
                    },
                    move |done, result, _| {
                        assert_ne!(result.unwrap(), ui);
                        assert_eq!(std::thread::current().id(), ui);
                        *done = true;
                    },
                )
            })
            .await;
        assert!(entity.read_with(cx, |done, _| *done));
    }
}
