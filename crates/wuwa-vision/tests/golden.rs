use serde::Deserialize;
use serde_json::Value;
use std::{
    error::Error,
    fs,
    io::BufReader,
    path::{Path, PathBuf},
    time::Instant,
};
use wuwakit_vision::frame::{ColorEncoding, Frame, PixelFormat};

#[cfg(not(target_arch = "wasm32"))]
#[path = "golden/echo_bag.rs"]
mod echo_bag;
#[path = "golden/icons.rs"]
mod icons;
#[path = "golden/screen.rs"]
mod screen;
#[cfg(not(target_arch = "wasm32"))]
#[path = "golden/tuning.rs"]
mod tuning;

type Result<T> = std::result::Result<T, Box<dyn Error>>;

#[derive(Debug, Deserialize)]
enum ScreenState {
    EchoBag,
    EchoUpgrade,
    EchoTune,
    TuneResult,
    ResonatorAttributes,
    ResonatorForte,
    ResonatorChain,
    ResonatorEchoes,
    WeaponInventory,
    Unknown,
}

// Validation only. Compare the original JSON to distinguish an omitted owner from null.
#[allow(dead_code)]
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Label {
    screen: ScreenState,
    commit: Option<bool>,
    echo_name: Option<String>,
    sonata: Option<String>,
    cost: Option<u8>,
    rarity: Option<u8>,
    level: Option<u8>,
    locked: Option<bool>,
    discarded: Option<bool>,
    equipped_by: Option<String>,
    main_stat: Option<wuwakit_schema::StatRoll>,
    substats: Option<Vec<wuwakit_schema::StatRoll>>,
    resonator: Option<String>,
    ascension: Option<u8>,
    stats: Option<Vec<Stat>>,
    sequence: Option<u8>,
    forte: Option<Forte>,
    inherent_skills: Option<[bool; 2]>,
    minor_nodes: Option<[bool; 8]>,
    slot: Option<u8>,
    weapon_name: Option<String>,
    rank: Option<u8>,
}

#[allow(dead_code)]
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Stat {
    key: String,
    value: f64,
}

#[allow(dead_code)]
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Forte {
    normal: Option<u8>,
    skill: Option<u8>,
    circuit: Option<u8>,
    liberation: Option<u8>,
    intro: Option<u8>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Clip {
    commits: Vec<Label>,
    unique_count: usize,
}

fn parse<T: serde::de::DeserializeOwned>(path: &Path, bytes: &[u8]) -> Result<T> {
    serde_json::from_slice(bytes).map_err(|e| format!("{}: {e}", path.display()).into())
}

fn matches_fields(expected: &Value, actual: &Value) -> bool {
    match (expected, actual) {
        (Value::Object(fields), Value::Object(values)) => fields
            .iter()
            .all(|(k, v)| values.get(k).is_some_and(|a| matches_fields(v, a))),
        (Value::Array(items), Value::Array(values)) => {
            items.len() == values.len()
                && items.iter().zip(values).all(|(e, a)| matches_fields(e, a))
        }
        // Labels write 14753 where a recognizer returns 14753.0.
        (Value::Number(e), Value::Number(a)) => e.as_f64() == a.as_f64(),
        _ => expected == actual,
    }
}

fn files(dir: &Path, suffix: &str, paths: &mut Vec<PathBuf>) -> Result<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        if entry.file_type()?.is_dir() {
            files(&entry.path(), suffix, paths)?;
        } else if entry.file_name().to_string_lossy().ends_with(suffix) {
            paths.push(entry.path());
        }
    }
    Ok(())
}

fn media(path: &Path) -> Result<Option<BufReader<fs::File>>> {
    use std::io::{BufRead, ErrorKind};
    let mut reader = match fs::File::open(path) {
        Ok(file) => BufReader::new(file),
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    if reader
        .fill_buf()?
        .starts_with(b"version https://git-lfs.github.com/spec/v1")
    {
        return Ok(None);
    }
    Ok(Some(reader))
}

fn decode(reader: BufReader<fs::File>) -> Result<Frame> {
    let mut reader = png::Decoder::new(reader).read_info()?;
    let mut pixels = vec![0; reader.output_buffer_size().ok_or("PNG too large")?];
    let info = reader.next_frame(&mut pixels)?;
    let format = match (info.color_type, info.bit_depth) {
        (png::ColorType::Rgb, png::BitDepth::Eight) => PixelFormat::Rgb8,
        (png::ColorType::Rgba, png::BitDepth::Eight) => PixelFormat::Rgba8,
        _ => return Err("expected RGB8 or RGBA8 PNG".into()),
    };
    Ok(Frame::new(
        info.width as usize,
        info.height as usize,
        info.line_size,
        format,
        ColorEncoding::Srgb,
        Instant::now(),
        pixels,
    )?)
}

fn annotate(path: &Path, frame: &Frame, screen: &wuwakit_vision::screen::Screen) -> Result<()> {
    let (width, height) = frame.size();
    let mut rgb = frame.rgb8().into_owned();
    if let Some(bag) = &screen.bag {
        for rect in bag.fields() {
            let pixels = rgb.as_chunks_mut::<3>().0;
            let color = if screen.obstructed {
                [255, 170, 0]
            } else {
                [0, 255, 90]
            };
            let stroke = (height / 720).max(1);
            for y in rect.top..rect.bottom {
                let row = &mut pixels[y * width + rect.left..y * width + rect.right];
                if y - rect.top < stroke || rect.bottom - y <= stroke {
                    row.fill(color);
                } else {
                    let end = row.len();
                    row[..stroke].fill(color);
                    row[end - stroke..].fill(color);
                }
            }
        }
    }
    fs::create_dir_all(path.parent().unwrap())?;
    let mut encoder = png::Encoder::new(
        fs::File::create(path)?,
        width.try_into()?,
        height.try_into()?,
    );
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_compression(png::Compression::Fastest);
    encoder.add_text_chunk("Description".into(), format!("{screen:?}"))?;
    let mut writer = encoder.write_header()?;
    writer.write_image_data(&rgb)?;
    writer.finish()?;
    Ok(())
}

#[test]
fn replay() -> Result<()> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let fixtures = root.join("fixtures");
    let heavy = fixtures.join("heavy");
    let mut paths = Vec::new();
    let golden = fixtures.join("golden");
    files(&golden, ".expected.json", &mut paths)?;
    let mut images = Vec::new();
    files(&golden, ".png", &mut images)?;
    for png in images {
        let label = png.with_extension("expected.json");
        assert!(label.is_file(), "{} has no label", png.display());
    }
    assert!(!paths.is_empty(), "no golden labels");
    if heavy.try_exists()? {
        files(&heavy, ".expected.json", &mut paths)?;
    }
    paths.sort();
    // `just verify-vision` sets this to require the stills and write annotated frames.
    let debug = std::env::var_os("VISION_DEBUG").is_some();
    let mut passed = 0;
    let mut pending = 0;
    let mut missing = 0;
    #[cfg(not(target_arch = "wasm32"))]
    let mut bag_reader = echo_bag::Reader::load()?;
    for path in paths {
        let bytes = fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
        let case = path.with_extension("");
        if path.starts_with(heavy.join("clips")) {
            let clip: Clip = parse(&path, &bytes)?;
            if media(&case.with_extension("mkv"))?.is_none()
                && media(&case.with_extension("avi"))?.is_none()
            {
                println!(
                    "missing heavy clip {}",
                    case.with_extension("mkv").display()
                );
                missing += 1;
            } else {
                println!(
                    "pending clip {} ({} commits, {} unique)",
                    case.display(),
                    clip.commits.len(),
                    clip.unique_count
                );
                pending += 1;
            }
            continue;
        }
        let label: Label = parse(&path, &bytes)?;
        let png = case.with_extension("png");
        assert!(
            png.is_file() || !png.starts_with(&golden),
            "{} is missing",
            png.display()
        );
        let Some(reader) = media(&png)? else {
            assert!(
                !debug || !png.starts_with(&golden),
                "{} is a Git LFS pointer. Run git lfs pull",
                png.display()
            );
            println!("missing PNG {} (absent or Git LFS pointer)", png.display());
            missing += 1;
            continue;
        };
        let frame = decode(reader).map_err(|e| format!("{}: {e}", png.display()))?;
        let recognized = wuwakit_vision::screen::classify(&frame);
        if debug {
            annotate(
                &root
                    .join("target/vision-debug")
                    .join(png.strip_prefix(&fixtures)?),
                &frame,
                &recognized,
            )?;
        }
        if !png.starts_with(&golden) {
            pending += 1;
            continue;
        }
        screen::check(&png, &frame, &label, &recognized);
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(reader) = &mut bag_reader {
            match label.screen {
                ScreenState::EchoBag => reader.check(&frame, &label, &png)?,
                ScreenState::EchoUpgrade | ScreenState::EchoTune | ScreenState::TuneResult => {
                    tuning::check(&frame, &label, &png, &mut reader.ocr)?
                }
                _ => {}
            }
        }
        passed += 1;
    }
    #[cfg(not(target_arch = "wasm32"))]
    match bag_reader {
        Some(reader) => reader.report(),
        None => println!("Echo Bag and tuning records: not checked, OCR_MODEL is not set"),
    }
    println!("Screens: {passed} passed, {pending} pending, {missing} missing");
    Ok(())
}

#[test]
fn invalid_labels_name_the_file() {
    let path = Path::new("bad.expected.json");
    for bytes in [
        r#"{"screen":"EchoBag","typo":1}"#,
        r#"{"screen":"Bag"}"#,
        r#"{"screen":"EchoBag","main_stat":{"key":"atk","value":1,"typo":2}}"#,
    ] {
        let error = parse::<Label>(path, bytes.as_bytes()).err().unwrap();
        assert!(error.to_string().contains("bad.expected.json"));
    }
}

#[test]
fn omitted_fields_are_unconstrained_but_null_and_empty_are_explicit() {
    use serde_json::json;
    let actual = json!({"screen":"EchoBag","equipped_by":"Rover","substats":[]});
    assert!(matches_fields(
        &json!({"screen":"EchoBag","substats":[]}),
        &actual
    ));
    assert!(matches_fields(&json!({"value":5}), &json!({"value":5.0})));
    assert!(!matches_fields(&json!({"equipped_by":null}), &actual));
    assert!(!matches_fields(&json!({"locked":null}), &actual));
    assert!(!matches_fields(
        &json!({"substats":[{"key":"atk_flat"}]}),
        &actual
    ));
}

#[cfg(not(target_arch = "wasm32"))]
#[path = "golden/weapon.rs"]
mod weapon;

#[cfg(not(target_arch = "wasm32"))]
#[path = "golden/resonator.rs"]
mod resonator;
