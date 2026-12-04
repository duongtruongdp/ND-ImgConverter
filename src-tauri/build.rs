fn main() {
    let requested_profile = std::env::var("ND_DISTRIBUTION_PROFILE").ok();
    let store_feature = std::env::var("CARGO_FEATURE_STORE_PROFILE").is_ok();
    match (store_feature, requested_profile.as_deref()) {
        (true, Some("store")) | (false, None | Some("direct")) => {}
        (true, other) => panic!("store-profile requires ND_DISTRIBUTION_PROFILE=store, got {other:?}"),
        (false, Some("store")) => panic!("ND_DISTRIBUTION_PROFILE=store requires Cargo feature store-profile"),
        (false, Some(other)) => panic!("unsupported ND_DISTRIBUTION_PROFILE={other}"),
    }
    println!("cargo:rerun-if-env-changed=ND_DISTRIBUTION_PROFILE");
    println!("cargo:rerun-if-changed=../scripts/downloader-versions.json");
    let versions = std::fs::read_to_string("../scripts/downloader-versions.json")
        .expect("downloader version manifest is missing");
    let yt_dlp_version = versions
        .lines()
        .find_map(|line| line.contains("\"ytDlpVersion\"").then(|| line.split('"').nth(3)).flatten()
        )
        .expect("ytDlpVersion is missing");
    println!("cargo:rustc-env=ND_EXPECTED_YTDLP_VERSION={yt_dlp_version}");
    tauri_build::build()
}
