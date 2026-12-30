//! The provider CLIs on the fake server, answering the fixed provider script.

#[derive(Debug, Clone, Copy, Default)]
pub struct Cli {
    pub installed: bool,
    pub signed_in: bool,
}

#[derive(Debug, Default)]
pub struct ProviderHost {
    pub claude: Cli,
    pub codex: Cli,
    pub installer_fails: bool,
    pub installs: Vec<String>,
}

impl ProviderHost {
    fn cli(&mut self, name: &str) -> &mut Cli {
        match name {
            "claude" => &mut self.claude,
            "codex" => &mut self.codex,
            other => panic!("unexpected provider {other}"),
        }
    }

    fn line(&mut self, name: &str) -> String {
        let cli = *self.cli(name);
        match (cli.installed, cli.signed_in) {
            (false, _) => format!("provider {name} missing - unknown"),
            (true, true) => format!("provider {name} installed 1.4.2 signed-in"),
            (true, false) => format!("provider {name} installed 1.4.2 signed-out"),
        }
    }

    pub fn reply(&mut self, op: &[&str]) -> String {
        match op {
            ["check"] => format!("{}\n{}\nok\n", self.line("claude"), self.line("codex")),
            ["install", name] if self.cli(name).installed => format!("{}\nok\n", self.line(name)),
            ["install", _] if self.installer_fails => "fail install-failed\n".into(),
            ["install", name] => {
                self.installs.push((*name).to_string());
                self.cli(name).installed = true;
                format!("{}\nok\n", self.line(name))
            }
            other => panic!("unexpected provider op {other:?}"),
        }
    }
}
