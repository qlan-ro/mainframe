use super::*;
use crate::env_boot::test_support::scratch_dir;

/// A home folder whose `config.json` is `config`, with `{data}` as the moved
/// data folder in it.
pub struct Home {
    pub root: PathBuf,
    pub config_dir: PathBuf,
    pub data_dir: PathBuf,
}

impl Home {
    pub fn with_config(config: &str) -> Self {
        let root = scratch_dir("place").canonicalize().unwrap();
        let home = Self {
            config_dir: root.join(".mainframe"),
            data_dir: root.join("moved"),
            root,
        };
        std::fs::create_dir_all(&home.config_dir).unwrap();
        std::fs::create_dir_all(&home.data_dir).unwrap();
        home.configure(config);
        home
    }

    pub fn configure(&self, config: &str) {
        let config = config.replace("{data}", &self.data_dir.to_string_lossy());
        std::fs::write(self.config_dir.join(CONFIG_FILE), config).unwrap();
    }

    pub fn place(&self) -> DaemonPlace {
        let home = self.root.to_string_lossy().into_owned();
        DaemonPlace::resolve(|key| (key == "HOME").then(|| home.clone()))
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

/// Compares without printing either one.
pub fn has_secret(place: &DaemonPlace, expected: &str) -> bool {
    place.auth_secret() == Some(expected)
}

#[test]
fn the_secret_stays_in_the_config_folder_when_the_data_folder_moves() {
    let home = Home::with_config(r#"{"dataDir":"{data}","authSecret":"configured"}"#);
    let place = home.place();
    assert_eq!(place.data_dir, home.data_dir);
    assert_eq!(place.config_dir, home.config_dir);
    assert!(has_secret(&place, "configured"));
}

#[test]
fn a_secret_the_daemon_makes_on_its_first_start_is_found_and_kept() {
    let home = Home::with_config("{}");
    let place = home.place();
    assert!(place.auth_secret().is_none());
    home.configure(r#"{"authSecret":"made"}"#);
    assert!(has_secret(&place, "made"));
    for later in [r#"{"authSecret":"edited"}"#, "{not json"] {
        home.configure(later);
        assert!(has_secret(&place, "made"));
    }
}

#[test]
fn the_files_with_secrets_are_known_in_both_folders_under_any_name() {
    let home = Home::with_config(r#"{"dataDir":"{data}"}"#);
    let place = home.place();
    for dir in [&home.config_dir, &home.data_dir] {
        for name in SECRET_FILES
            .into_iter()
            .chain(["config.json.invalid.17", "notes.json"])
        {
            let file = dir.join(name);
            if !file.exists() {
                std::fs::write(&file, "{}").unwrap();
            }
            let hard = dir.join(format!("copy-{name}"));
            let soft = dir.join(format!("link-{name}"));
            std::fs::hard_link(&file, &hard).unwrap();
            std::os::unix::fs::symlink(&file, &soft).unwrap();
            for path in [&file, &hard, &soft] {
                assert_eq!(place.is_secret(path), name != "notes.json", "{path:?}");
            }
        }
        assert!(!place.is_secret(&dir.join("missing.json")));
    }
}

#[test]
fn a_folder_the_daemon_left_keeps_its_secrets() {
    let home = Home::with_config(r#"{"dataDir":"{data}"}"#);
    let left = home.data_dir.join("automation-credentials.json");
    std::fs::write(&left, "{}").unwrap();
    let before = home.place();
    home.configure("{}");
    assert!(home.place().following(&before).is_secret(&left));
}

#[test]
fn a_folder_behind_a_link_keeps_its_secrets_when_the_link_moves_on() {
    let home = Home::with_config(r#"{"dataDir":"{data}"}"#);
    let [first, second] = ["first", "second"].map(|name| home.root.join(name));
    for dir in [&first, &second] {
        std::fs::create_dir(dir).unwrap();
        std::fs::write(dir.join("automation-credentials.json"), "{}").unwrap();
    }
    let lead_to = |dir: &Path| std::os::unix::fs::symlink(dir, &home.data_dir).unwrap();
    std::fs::remove_dir(&home.data_dir).unwrap();
    lead_to(&first);
    let before = home.place();
    std::fs::remove_file(&home.data_dir).unwrap();
    lead_to(&second);
    let now = home.place().following(&before);
    for dir in [&first, &second] {
        assert!(now.is_secret(&dir.join("automation-credentials.json")));
    }
}
