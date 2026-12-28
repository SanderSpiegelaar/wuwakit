use super::*;
use std::collections::BTreeMap;
use uuid::Uuid;
use wuwakit_schema::{
    AccountDiagnostic, ConfirmedBanner, ConveneCoverage, ConvenePull, MultiTeamResult,
    SquadDiagnostic, TuningResult,
};
use wuwakit_solver::search::diagnostic::{Action, diagnostic};

#[derive(Default)]
pub(super) struct Results {
    pub teams: Option<Teams>,
    pub schedule: Option<Rc<ranking::Plan>>,
    pub tuning: BTreeMap<Uuid, TuningResult>,
    pub settings: Option<(u8, Option<u32>)>,
}

pub(super) struct Teams {
    squads: Vec<SquadDiagnostic>,
    requests: Vec<WeightedSquad>,
}

impl Teams {
    pub(super) fn found(request: &SolverRequest, result: MultiTeamResult) -> Option<Self> {
        let SolverRequest::TeamSearch { squads: inputs } = request else {
            return None;
        };
        let MultiTeamResult::Found { squads, .. } = result else {
            return None;
        };
        let requests = inputs
            .iter()
            .map(|input| WeightedSquad {
                scenario: input.scenario.clone(),
                stage: input.stage.clone(),
                weight: input.weight,
            })
            .collect();
        Some(Self { squads, requests })
    }
}

#[derive(serde::Deserialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub(super) enum Request {
    Farming {},
    Cleanup {},
    Endgame {
        resonator_id: Option<u32>,
    },
    Pulls {
        coverage: Vec<ConveneCoverage>,
        pulls: Vec<ConvenePull>,
        banners: Vec<ConfirmedBanner>,
    },
}

impl Results {
    pub(super) fn project(
        &self,
        bundle: &GameDataBundle,
        account: &WosDocument,
        snapshot: &SolverSnapshot,
        request: Request,
    ) -> Result<AccountDiagnostic, JsValue> {
        let action = match &request {
            Request::Farming {} => Action::Farming(
                self.schedule
                    .as_deref()
                    .ok_or_else(|| error(MissingField, "budget", "Run a schedule first"))?,
            ),
            Request::Cleanup {} => {
                if self.settings.is_none() && !snapshot.echoes.is_empty() {
                    return Err(error(
                        MissingField,
                        "topUnrolledEchoCandidates",
                        "Run tuning first",
                    ));
                }
                Action::Cleanup(&self.tuning)
            }
            Request::Endgame {
                resonator_id: Some(id),
            } => Action::Card(*id),
            Request::Endgame { resonator_id: None } => {
                let Some(Teams { squads, requests }) = &self.teams else {
                    return Err(error(
                        MissingField,
                        "squadDiagnostics",
                        "Run a team search or select a build",
                    ));
                };
                Action::Endgame { squads, requests }
            }
            Request::Pulls {
                coverage,
                pulls,
                banners,
            } => Action::Pulls {
                coverage,
                pulls,
                banners,
            },
        };
        diagnostic(bundle, account, snapshot, action).map_err(score)
    }
}

#[wasm_bindgen]
impl Session {
    /// Uses completed jobs for the loaded snapshot. Endgame with resonatorId needs no team job.
    pub fn diagnostic(&self, json: &str) -> Result<JsValue, JsValue> {
        let (account, snapshot) = self
            .loaded
            .as_ref()
            .ok_or_else(|| error(MissingField, "account", "Load an account first"))?;
        if matches!(self.state, State::Running(_)) {
            return Err(error(InvalidField, "result", "Request still running"));
        }
        let result = self
            .results
            .project(&self.bundle, account, snapshot, decode(json)?)?;
        // Numeric Sonata IDs must be JSON object keys.
        output(
            &serde_json::to_value(result)
                .map_err(|e| error(InvalidField, "result", e.to_string()))?,
        )
    }
}
