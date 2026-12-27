fn main() {
    let output = wuwakit_wasm::parity::native_results();
    std::fs::write(
        concat!(env!("CARGO_MANIFEST_DIR"), "/tests/parity/expected.json"),
        serde_json::to_string_pretty(&output).unwrap() + "\n",
    )
    .unwrap();
}
