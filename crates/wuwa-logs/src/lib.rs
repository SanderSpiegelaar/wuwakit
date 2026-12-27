//! Local log parsing and Convene history import.

pub mod history;
pub mod locate;
pub mod log_url;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("Game installation not found. Choose the game or launcher folder.")]
    InstallNotFound,
    #[error("No history URL found. Open Convene History in the game.")]
    NoHistory,
    #[error("Could not read the game log.")]
    ReadLog,
}
