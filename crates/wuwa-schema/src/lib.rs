//! Versioned Rust types shared by every client, exported to TypeScript with `ts-rs`.

mod account;
pub mod convert;
mod fingerprint;
pub mod import;
pub mod matching;
mod merge;
mod patch;
mod stats;

pub use account::{EchoItem, ForteLevels, MaterialBalance, ResonatorState, WeaponItem};
pub use fingerprint::{Fingerprint, fingerprint};
pub use merge::{EchoObservation, ResonatorObservation, WeaponObservation};
pub use stats::{StatKey, StatRoll};

pub mod bundle;
pub use bundle::{GameDataBundle, parse_bundle, validate_bundle};
mod validation;
pub use validation::*;

mod diagnostic;
pub use diagnostic::*;

mod results;
pub use results::*;

mod sync;
pub use sync::*;

mod snapshot;
pub use snapshot::*;

pub mod manifest;
pub use manifest::{ScannerManifest, parse_manifest, validate_manifest};

mod request;
pub use request::*;
pub mod waveplate;
