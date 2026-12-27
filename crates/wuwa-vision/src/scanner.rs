//! Stable Watch Mode events. Feed frames and ticks on one monotonic timeline.
use crate::{
    capture::Suspension,
    frame::Frame,
    manifest::Manifest,
    ocr::Ocr,
    screen::{Screen, ScreenState, classify},
    screens::{attributes, chain, echo_bag, tuning, weapon},
};
use std::{error::Error, sync::Arc, time::Duration};
use wuwakit_schema::{EchoObservation, GameDataBundle, ResonatorObservation, WeaponObservation};

const SETTLE: Duration = Duration::from_millis(100);

#[derive(Debug, PartialEq)]
pub enum Observation {
    Bag(EchoObservation),
    /// A panel needs session context. New rolls alone cannot create an Echo.
    Tuning(tuning::Reading),
    Weapon(WeaponObservation),
    Attributes(attributes::Attributes),
    Chain(ResonatorObservation),
}

#[derive(Debug, PartialEq)]
pub enum Event {
    ScreenChanged(ScreenState),
    Observation(Arc<Observation>),
    Suspended(Suspension),
    SessionEnded,
}

#[derive(Default, PartialEq)]
enum Editing {
    #[default]
    Outside,
    Unsettled,
    Settled,
}

fn editing(screen: ScreenState) -> bool {
    use ScreenState::*;
    matches!(screen, EchoUpgrade | EchoTune | TuneResult)
}

/// Equal timestamps can replace a reading but add no elapsed time. Older frames
/// and ticks are ignored. A pause always takes effect, even if delivered late.
#[derive(Default)]
pub struct Scanner {
    now: Duration,
    suspended: Option<Suspension>,
    screen: Option<ScreenState>,
    candidate: Option<(ScreenState, Duration)>,
    reading: Option<(Arc<Observation>, Duration)>,
    /// Last readable selection since an Echo panel settled, even if it never settled.
    last_bag: Option<Arc<Observation>>,
    /// Selection emitted since then. An upgrade changes the Echo, so an older one
    /// cannot prove that a brief visit selected the same copy.
    emitted_bag: Option<Arc<Observation>>,
    committed: Option<Arc<Observation>>,
    editing: Editing,
}

impl Scanner {
    /// Use the caller's timestamp even when replaying a previously captured frame.
    pub fn frame(
        &mut self,
        at: Duration,
        frame: &Frame,
        ocr: &mut Ocr,
        manifest: &Manifest,
        patch: &GameDataBundle,
    ) -> Result<Vec<Event>, Box<dyn Error>> {
        use ScreenState::*;
        if at < self.now {
            return Ok(vec![]);
        }
        let screen = classify(frame);
        self.sample(at, &screen, || {
            if manifest.data().game_version != patch.patch {
                return Ok(None);
            }
            Ok(match screen.state {
                EchoBag => echo_bag::read(frame, ocr, manifest, patch)?.map(Observation::Bag),
                EchoUpgrade | EchoTune | TuneResult => {
                    tuning::read(frame, ocr, patch)?.map(Observation::Tuning)
                }
                WeaponInventory => {
                    weapon::read(frame, ocr, manifest, patch)?.map(Observation::Weapon)
                }
                ResonatorAttributes => {
                    attributes::read(frame, ocr, patch)?.map(Observation::Attributes)
                }
                ResonatorChain => chain::read(frame, manifest).map(Observation::Chain),
                ResonatorForte | ResonatorEchoes | Unknown => None,
            })
        })
    }

    fn sample(
        &mut self,
        at: Duration,
        classified: &Screen,
        read: impl FnOnce() -> Result<Option<Observation>, Box<dyn Error>>,
    ) -> Result<Vec<Event>, Box<dyn Error>> {
        if at < self.now {
            return Ok(vec![]);
        }
        let screen = classified.state;
        let value = if classified.obstructed || screen == ScreenState::Unknown {
            None
        } else {
            match read() {
                Ok(value) => value,
                Err(error) => {
                    // A failed read must not leave the preceding frame eligible for a tick.
                    self.now = at;
                    self.candidate = None;
                    self.reading = None;
                    if editing(screen) {
                        self.editing = Editing::Unsettled;
                    }
                    return Err(error);
                }
            }
        };
        self.suspended = None;
        if self.candidate.map(|(s, _)| s) != Some(screen) {
            self.candidate = Some((screen, at));
            self.reading = None;
        }
        if self.reading.as_ref().map(|(v, _)| v.as_ref()) != value.as_ref() {
            self.reading = value.map(|v| (Arc::new(v), at));
            if screen == ScreenState::EchoBag
                && let Some((value, _)) = &self.reading
            {
                self.last_bag = Some(value.clone());
            }
        }
        if editing(screen) {
            self.editing = Editing::Unsettled;
        }
        Ok(self.tick(at))
    }

    /// No new frame means the last picture is unchanged, even after a long gap.
    pub fn tick(&mut self, at: Duration) -> Vec<Event> {
        let mut events = vec![];
        if at < self.now {
            return events;
        }
        self.now = at;
        let Some((screen, since)) = self.candidate else {
            return events;
        };
        if at - since < SETTLE {
            return events;
        }
        if !editing(screen) {
            if self.editing == Editing::Unsettled
                || (screen == ScreenState::Unknown && self.screen != Some(screen))
            {
                events.push(Event::SessionEnded);
                self.committed = None;
            }
            self.editing = Editing::Outside;
        }
        if editing(screen) {
            let selected = self.last_bag.take();
            let emitted = self.emitted_bag.take();
            if selected.is_some() && selected != emitted {
                events.push(Event::SessionEnded);
                self.committed = None;
            }
        }
        if self.screen != Some(screen) {
            self.screen = Some(screen);
            self.committed = None;
            events.push(Event::ScreenChanged(screen));
        }
        if let Some((value, start)) = &self.reading
            && at - *start >= SETTLE
        {
            if editing(screen) {
                self.editing = Editing::Settled;
            }
            if self.committed.as_ref() != Some(value) {
                self.committed = Some(value.clone());
                if screen == ScreenState::EchoBag {
                    self.emitted_bag = Some(value.clone());
                }
                events.push(Event::Observation(value.clone()));
            }
        }
        events
    }

    pub fn suspend(&mut self, at: Duration, reason: Suspension) -> Vec<Event> {
        self.now = self.now.max(at);
        if self.suspended == Some(reason) {
            return vec![];
        }
        let mut events = vec![Event::Suspended(reason)];
        if self.suspended.is_none() {
            events.push(Event::SessionEnded);
        }
        *self = Self {
            now: self.now,
            suspended: Some(reason),
            ..Self::default()
        };
        events
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Event::{Observation as Observed, ScreenChanged, SessionEnded, Suspended};
    use ScreenState::*;

    fn ms(n: u64) -> Duration {
        Duration::from_millis(n)
    }

    fn bag(id: u32, level: u8) -> Observation {
        Observation::Bag(EchoObservation {
            echo_id: Some(id),
            level: Some(level),
            ..Default::default()
        })
    }

    fn screen(state: ScreenState) -> Screen {
        Screen {
            state,
            bag: None,
            obstructed: false,
        }
    }

    fn feed(
        scanner: &mut Scanner,
        time: u64,
        state: ScreenState,
        value: Observation,
    ) -> Vec<Event> {
        scanner
            .sample(ms(time), &screen(state), || Ok(Some(value)))
            .unwrap()
    }

    #[test]
    fn scroll_and_mixed_fields_restart_the_wait_then_revisits_emit() {
        let mut s = Scanner::default();
        for (t, id, level) in [(0, 1, 5), (30, 2, 5), (60, 3, 5), (90, 3, 10)] {
            assert!(feed(&mut s, t, EchoBag, bag(id, level)).is_empty());
        }
        assert_eq!(
            feed(&mut s, 160, EchoBag, bag(3, 10)),
            [ScreenChanged(EchoBag)]
        );
        assert_eq!(
            feed(&mut s, 190, EchoBag, bag(3, 10)),
            [Observed(bag(3, 10).into())]
        );
        assert!(feed(&mut s, 300, EchoBag, bag(3, 10)).is_empty());
        for (t, id) in [(400, 1), (600, 3)] {
            assert!(feed(&mut s, t, EchoBag, bag(id, 10)).is_empty());
            assert_eq!(s.tick(ms(t + 100)), [Observed(bag(id, 10).into())]);
        }
    }

    #[test]
    fn flash_obstruction_partial_and_error_break_a_pair() {
        for interruption in [
            screen(Unknown),
            Screen {
                obstructed: true,
                ..screen(EchoBag)
            },
            screen(EchoBag),
        ] {
            let mut s = Scanner::default();
            assert!(feed(&mut s, 0, EchoBag, bag(1, 5)).is_empty());
            let events = s
                .sample(ms(70), &interruption, || {
                    assert!(!interruption.obstructed && interruption.state != Unknown);
                    Ok(None)
                })
                .unwrap();
            assert!(events.is_empty());
            let mut events = feed(&mut s, 100, EchoBag, bag(1, 5));
            events.extend(s.tick(ms(199)));
            assert!(events.iter().all(|e| *e == ScreenChanged(EchoBag)));
            events.extend(s.tick(ms(200)));
            assert_eq!(events, [ScreenChanged(EchoBag), Observed(bag(1, 5).into())]);
            assert!(feed(&mut s, 210, EchoBag, bag(2, 5)).is_empty());
            assert!(
                s.sample(ms(310), &screen(EchoBag), || Err("ocr".into()))
                    .is_err()
            );
            assert!(s.tick(ms(500)).is_empty());
        }
    }

    #[test]
    fn static_frame_commits_once_even_with_late_or_repeated_timestamps() {
        let mut s = Scanner::default();
        assert!(feed(&mut s, 100, EchoBag, bag(1, 5)).is_empty());
        assert!(feed(&mut s, 100, EchoBag, bag(2, 5)).is_empty());
        assert!(feed(&mut s, 50, Unknown, bag(1, 5)).is_empty());
        assert!(s.tick(ms(199)).is_empty());
        assert_eq!(
            s.tick(ms(2100)),
            [ScreenChanged(EchoBag), Observed(bag(2, 5).into())]
        );
        assert!(s.tick(ms(2100)).is_empty());
        assert!(s.tick(ms(1)).is_empty());
        assert!(s.tick(ms(4100)).is_empty());
    }

    #[test]
    fn pause_and_stable_unknown_each_end_once() {
        let mut s = Scanner::default();
        for t in [0, 400, 800] {
            assert!(feed(&mut s, t, EchoBag, bag(1, 5)).is_empty());
            assert_eq!(
                s.tick(ms(t + 100)),
                [ScreenChanged(EchoBag), Observed(bag(1, 5).into())]
            );
            match t {
                0 => {
                    let reason = Suspension::Minimized;
                    assert_eq!(s.suspend(ms(90), reason), [Suspended(reason), SessionEnded]);
                    assert!(s.suspend(ms(230), reason).is_empty());
                }
                400 => {
                    assert!(feed(&mut s, 550, Unknown, bag(1, 5)).is_empty());
                    assert_eq!(s.tick(ms(650)), [SessionEnded, ScreenChanged(Unknown)]);
                }
                _ => {}
            }
            assert!(s.tick(ms(t + 350)).is_empty());
        }
    }

    fn panel() -> Observation {
        Observation::Tuning(tuning::Reading::Panel(EchoObservation {
            echo_id: Some(1),
            ..Default::default()
        }))
    }

    #[test]
    fn last_readable_bag_selection_controls_the_upgrade_session() {
        for (committed, levels, ends) in [
            (true, &[15][..], true),
            (true, &[15, 5], false),
            (true, &[], false),
            // An earlier visit can have left another copy selected.
            (false, &[15], true),
            (false, &[], false),
        ] {
            let mut s = Scanner::default();
            if committed {
                feed(&mut s, 0, EchoBag, bag(1, 5));
                assert_eq!(
                    s.tick(ms(100)),
                    [ScreenChanged(EchoBag), Observed(bag(1, 5).into())]
                );
            } else {
                s.sample(ms(0), &screen(EchoBag), || Ok(None)).unwrap();
                assert_eq!(s.tick(ms(100)), [ScreenChanged(EchoBag)]);
            }
            for &level in levels {
                assert!(feed(&mut s, 110, EchoBag, bag(1, level)).is_empty());
            }
            for state in [EchoBag, Unknown] {
                assert!(
                    s.sample(ms(120), &screen(state), || Ok(None))
                        .unwrap()
                        .is_empty()
                );
            }
            assert!(feed(&mut s, 130, EchoTune, panel()).is_empty());
            assert!(feed(&mut s, 150, EchoUpgrade, panel()).is_empty());
            let mut expected = vec![];
            if ends {
                expected.push(SessionEnded);
            }
            expected.extend([ScreenChanged(EchoUpgrade), Observed(panel().into())]);
            assert_eq!(s.tick(ms(250)), expected);
            assert!(feed(&mut s, 260, EchoTune, panel()).is_empty());
            assert_eq!(
                s.tick(ms(360)),
                [ScreenChanged(EchoTune), Observed(panel().into())]
            );
        }
    }

    #[test]
    fn another_screen_preserves_the_last_readable_bag_selection() {
        for return_to_first in [false, true] {
            let mut s = Scanner::default();
            feed(&mut s, 0, EchoBag, bag(1, 5));
            s.tick(ms(100));
            feed(&mut s, 110, EchoBag, bag(1, 15));
            s.sample(ms(120), &screen(WeaponInventory), || Ok(None))
                .unwrap();
            assert_eq!(s.tick(ms(220)), [ScreenChanged(WeaponInventory)]);
            if return_to_first {
                assert!(feed(&mut s, 230, EchoBag, bag(1, 5)).is_empty());
            }
            s.sample(ms(240), &screen(EchoBag), || Ok(None)).unwrap();
            assert!(feed(&mut s, 250, EchoUpgrade, panel()).is_empty());
            let mut expected = vec![];
            if !return_to_first {
                expected.push(SessionEnded);
            }
            expected.extend([ScreenChanged(EchoUpgrade), Observed(panel().into())]);
            assert_eq!(s.tick(ms(350)), expected);
        }
    }

    #[test]
    fn any_brief_readable_bag_visit_between_upgrades_ends_the_session() {
        for level in [Some(15), Some(5), None] {
            let mut s = Scanner::default();
            feed(&mut s, 0, EchoBag, bag(1, 5));
            s.tick(ms(100));
            feed(&mut s, 200, EchoUpgrade, panel());
            s.tick(ms(300));
            let visit = s
                .sample(ms(400), &screen(EchoBag), || Ok(level.map(|l| bag(1, l))))
                .unwrap();
            assert!(visit.is_empty());
            assert!(feed(&mut s, 450, EchoUpgrade, panel()).is_empty());
            let expected = if level.is_some() {
                vec![SessionEnded, Observed(panel().into())]
            } else {
                vec![]
            };
            assert_eq!(s.tick(ms(550)), expected);
            assert!(s.tick(ms(700)).is_empty());
        }
    }

    #[test]
    fn tabs_and_results_keep_one_session_until_an_unsettled_close() {
        use wuwakit_schema::{StatKey, StatRoll};
        for obstructed in [false, true] {
            let mut s = Scanner::default();
            for (t, state) in [
                (0, EchoUpgrade),
                (200, EchoTune),
                (400, TuneResult),
                (600, EchoTune),
            ] {
                let value = || {
                    if state == TuneResult {
                        Observation::Tuning(tuning::Reading::NewRolls(vec![StatRoll {
                            key: StatKey::CritRate,
                            value: 8.6,
                        }]))
                    } else {
                        panel()
                    }
                };
                assert!(feed(&mut s, t, state, value()).is_empty());
                assert_eq!(
                    s.tick(ms(t + 100)),
                    [ScreenChanged(state), Observed(value().into())]
                );
            }
            let mut expected = vec![];
            if obstructed {
                let modal = Screen {
                    obstructed: true,
                    ..screen(EchoUpgrade)
                };
                assert!(
                    s.sample(ms(730), &modal, || unreachable!())
                        .unwrap()
                        .is_empty()
                );
                assert_eq!(s.tick(ms(830)), [ScreenChanged(EchoUpgrade)]);
                expected.push(SessionEnded);
            }
            assert!(feed(&mut s, 900, EchoBag, bag(2, 5)).is_empty());
            expected.extend([ScreenChanged(EchoBag), Observed(bag(2, 5).into())]);
            assert_eq!(s.tick(ms(1000)), expected);
            assert!(s.tick(ms(1100)).is_empty());
        }
    }
}
