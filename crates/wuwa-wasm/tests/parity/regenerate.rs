fn main() {
    let output = wuwakit_wasm::parity::native_results();
    std::fs::write(
        concat!(env!("CARGO_MANIFEST_DIR"), "/tests/parity/expected.json"),
        serde_json::to_string_pretty(&output).unwrap() + "\n",
    )
    .unwrap();

    let diagnostics = wuwakit_wasm::parity::native_diagnostics();
    for (name, value) in diagnostics.as_object().unwrap() {
        std::fs::write(
            format!(
                "{}/tests/parity/diagnostic/{name}.json",
                env!("CARGO_MANIFEST_DIR")
            ),
            serde_json::to_string_pretty(value).unwrap() + "\n",
        )
        .unwrap();
    }
}
