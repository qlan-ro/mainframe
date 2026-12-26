//! Only strings are checked here. No command runs.

use super::*;

/// A home with the project `app`, and a temp folder beside it.
struct Machine {
    _root: tempfile::TempDir,
    home: PathBuf,
    app: PathBuf,
    temp: PathBuf,
}

impl Machine {
    fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        let base = root.path().canonicalize().unwrap();
        let (home, app, temp) = (base.join("home"), base.join("home/app"), base.join("temp"));
        for folder in ["home/app/.git", "home/app/src", "home/app-old", "temp/a b"] {
            std::fs::create_dir_all(base.join(folder)).unwrap();
        }
        Self {
            _root: root,
            home,
            app,
            temp,
        }
    }

    fn may_run(&self, command: &str, flagged: bool, working: &Path) -> bool {
        let command = command
            .replace("APP", self.app.to_str().unwrap())
            .replace("TEMP", self.temp.to_str().unwrap())
            .replace("HOME", self.home.to_str().unwrap());
        let temp = [self.temp.clone()];
        may_run(
            "Bash",
            &command,
            flagged,
            &Places::new(working, Some(&self.home), &temp),
        )
    }

    #[track_caller]
    fn check(&self, cases: &[(&str, bool)]) {
        let wrong =
            |(command, runs): &&(&str, bool)| self.may_run(command, false, &self.app) != *runs;
        let wrong: Vec<_> = cases.iter().filter(wrong).collect();
        assert!(wrong.is_empty(), "{wrong:#?}");
    }
}

/// Shortened from commands that stopped real chats.
#[test]
fn a_command_that_stopped_a_real_chat_runs_unless_its_delete_is_unclear() {
    #[rustfmt::skip]
    let cases = [
        ("cd APP; python3 - <<'EOF'\ns=s.replace(\"it's\",'')\nEOF\nF=$(git diff --name-only); npx prettier --write ${(f)F} > /dev/null", true),
        ("cd ../..; U=$(git ls-files ui | grep -i 'tunnel'); for f in ${(f)U}; do case $f in *test*) ;; *) cat $f;; esac; done", true),
        ("P=$(pgrep -f 'hunt.py' | head -1); for k in ${(f)K}; do pkill -P $k; kill $k; done", true),
        ("kids=$(pgrep -P 45152); kill 45152; for k in ${(f)kids}; do kill $k; done; sleep 1", true),
        ("cd APP/src 2>/dev/null || cd APP; F=$(git ls-files | grep -v test); wc -l ${(f)F}; cat ${(f)F} | split -b 29000 - TEMP/part-", true),
        ("cat > t.cjs <<'E'\nwindow.db={doc:i=>({delete:async()=>w.push([i,'del'])})};`${O}-${w}.png`\nE\nnode t.cjs", true),
        ("runs=(${(f)\"$(grep -l '\"id\"' $R/wf_*/journal.jsonl | xargs -n1 dirname)\"}); echo $runs", true),
        ("f=$(ls -t ~/.codex/*.jsonl | head -5); for x in ${(f)f}; do grep -o '\"limits\":{.\\{0,300\\}' $x; done", true),
        ("sed -i '' 's/a/b/' x.tsx && FILES=($(git diff --name-only) y.md) && pnpm exec eslint ${(M)FILES:#*.ts*} 2>&1 | tail", true),
        ("cat > $S/docs.py <<'E'\nprint(1)\nE\npython3 -I $S/docs.py; rm -r $S/*_docs.py", false),
        ("cd TEMP/w; rm -rf fv/*; python3 fv.py", false),
        ("L=TEMP/ci; mkdir -p $L; rm -f $L/*\nrun(){ n=$1; shift; ( \"$@\" > $L/$n.log 2>&1 ) & }\nwait", false),
        ("K=TEMP/keep\nfor f in $(ls $K); do cp $K/$f src/$(echo $f | sed 's/__/\\//g'); rm $K/$f; done", false),
        ("S=TEMP/fix; cd $S; ./loop now; rm -rf run/*; ./loop wait; rm -rf \"$S\"", false),
        ("cd TEMP/qa; rm -f probe.mjs shots/*\npython3 - <<'EOF'\nprint(1)\nEOF", false),
        ("Q=TEMP/qa\nrm -rf $Q/embed $Q/shots/* $Q/*.log\ncd APP && git status", false),
        ("cd ${$(getconf DARWIN_USER_TEMP_DIR)%/} && for x in IqeG88 fBuYx4; do rm -rf \"./mf-play-$x\"; done", false),
        ("F=(${(f)\"$(git status --short)\"})\ngit commit -q -F - -- $F <<'E'\nDrop a mark\n\n- A diff that's gone\nE\ngit status --short; rm -rf TEMP/ui-fix1", false),
    ];
    Machine::new().check(&cases);
}

#[test]
fn a_delete_runs_only_when_its_text_names_every_path() {
    #[rustfmt::skip]
    let cases = [
        ("rm -rf APP/dist", true),
        ("rm APP/a.txt APP/src/b.txt TEMP/c.txt", true),
        ("rm -rf -- 'TEMP/a b' \"APP/my notes\" APP/'x'y", true),
        ("rm -r --force -dv APP/dist", true),
        ("rmdir TEMP/one && unlink APP/two; rm TEMP/three\nrm 'TEMP/a;b' ;\n", true),
        ("rm -rf APP/rm/ln/mv", true),
        ("rm -rf ~", false),
        ("rm -rf ~/build", false),
        ("rm -rf \"$X\"/*", false),
        ("rm -rf $(echo APP/dist)", false),
        ("rm -rf `echo APP/dist`", false),
        ("rm -rf .", false),
        ("rm -rf dist", false),
        ("rm -rf APP/dist/*", false),
        ("rm -rf 'APP/dist/*'", false),
        ("rm -rf APP/{a,b}", false),
        ("rm -rf APP/a\\ b", false),
        ("rm -rf APP/src/../../app-old", false),
        ("rm -rf APP/dist(N)", false),
        ("rm -rf 'APP/dist", false),
        ("rm -rf", false),
        ("rm -rf --", false),
        ("rm --files=x APP/dist", false),
        ("rm --no-preserve-root -rf APP/dist", false),
        ("rm -rf -- APP/dist -old", false),
        ("rm APP/dist -rf", false),
        ("rmdir -p APP/folder", false),
        ("rmdir -vp APP/folder", false),
        ("rmdir --parents APP/folder", false),
        ("shred -u APP/log", false),
        ("srm APP/log", false),
        ("RM -rf HOME/data", false),
        ("Rm -rf APP/dist", false),
        ("rm -rf APP/dist > log", false),
        ("rm -rf APP/dist 2>/dev/null", false),
        ("rm -rf APP/dist &>/dev/null", false),
        ("rm -rf APP/dist &>>log", false),
        ("rm -rf APP/one; rm -rf $X", false),
        ("rm -rf APP/one dist", false),
    ];
    Machine::new().check(&cases);
}

/// Any other command could change what the paths mean, or hold a delete of its own.
#[test]
fn a_delete_beside_anything_else_does_not_run() {
    #[rustfmt::skip]
    let cases = [
        ("mv APP/.worktrees/a TEMP/old && rm -rf TEMP/old", false),
        ("mv APP/cache APP/old && rm -rf APP/old/data", false),
        ("MV APP/.worktrees/a TEMP/old && rm -rf TEMP/old", false),
        ("git worktree move a TEMP/old; rm -rf TEMP/old", false),
        ("git clone x TEMP/new; rm -rf TEMP/new/x", false),
        ("mount -t nfs host:/x TEMP/mnt && rm -rf TEMP/mnt/a", false),
        ("hdiutil attach x.dmg -mountpoint TEMP/mnt; rm -rf TEMP/mnt/a", false),
        ("ln -sfn HOME/app-old APP/dist; echo ${(f)F}; rm -rf APP/dist/", false),
        ("cp -RP APP/out TEMP/out; rm -rf TEMP/out/", false),
        ("tar xf a.tar -C TEMP && rm -rf TEMP/a/", false),
        ("python3 setup.py; rm -rf APP/dist", false),
        ("cd HOME && rm -rf -- TEMP/artifacts -old", false),
        ("cd APP && rm -rf APP/dist", false),
        ("make &>/dev/null; rm -rf APP/dist & ls", false),
        ("for s in 1 2; do rm -rf APP/dist; make; done", false),
        ("(rm -rf TEMP/one)", false),
        ("rm -rf APP/dist &", false),
        ("rm -rf APP/dist | cat", false),
        ("rm -rf APP/dist || true", false),
        ("rm -rf APP/dist # old", false),
        ("rm(){ echo no; }; rm -rf APP/dist", false),
        ("/bin/rm -rf APP/dist", false),
        ("\\rm -rf APP/dist", false),
        ("sudo rm -rf APP/dist", false),
        ("PATH=x rm -rf APP/dist", false),
        ("ls | xargs rm -rf APP/dist", false),
        ("bash -c 'rm -rf APP/dist'", false),
        ("bash <<E\nrm -rf APP/dist\nE", false),
        ("python3 -c 'import os; os.system(\"cd x\\nrm -rf y\")'", false),
        ("python3 -c 'import shutil; shutil.rmtree(\"x\")'", false),
        ("node -e 'fs.rmSync(\"x\", {recursive: true})'", false),
        ("npx rimraf APP/dist", false),
        ("pwsh -c 'Remove-Item APP/dist'", false),
        ("find APP -name x -delete", false),
        ("echo done # then rm the rest", false),
        ("echo 'never rm'", false),
        ("docker run --rm -it image; npm run rm-old; farm rmx", true),
        ("ln -s HOME/app-old APP/dist; mv a b; echo ${(f)F} del", true),
    ];
    Machine::new().check(&cases);
}

#[cfg(unix)]
#[test]
fn a_delete_stays_strictly_inside_the_project_or_a_temp_folder() {
    let machine = Machine::new();
    for (link, target) in [
        ("home/app/out", "home/app-old"),
        ("home/app/in", "home/app/src"),
        ("temp/gone", "nowhere"),
    ] {
        let base = machine.home.parent().unwrap();
        std::os::unix::fs::symlink(base.join(target), base.join(link)).unwrap();
    }
    #[cfg(target_os = "macos")]
    machine.check(&[("rm -rf APP/.GIT", false), ("rm -rf APP/.Git/x", false)]);
    machine.check(&[
        ("rm -rf APP/not/there/yet", true),
        ("rm -rf APP/in/x", true),
        ("rm -rf APP/.github", true),
        ("rm -rf APP/src/.git", false),
        ("rm APP/out", true),
        ("rm -rf APP/out/", false),
        ("rm -rf APP/out/.", false),
        ("rm -rf APP/out/x", false),
        ("rm -rf TEMP/gone/x", false),
        ("rm -rf APP", false),
        ("rm -rf APP/", false),
        ("rm -rf APP/.", false),
        ("rm -rf TEMP", false),
        ("rm -rf APP/.git", false),
        ("rm -rf APP/.git/index.lock", false),
        ("rm -rf APP/src/ APP//.git", false),
        ("rm -rf APP-old", false),
        ("rm -rf APP-old/x", false),
        ("rm -rf HOME", false),
        ("rm -rf HOME/x", false),
        ("rm -rf /", false),
        ("rm -rf /x", false),
    ]);
}

#[cfg(unix)]
#[test]
fn a_delete_leaves_git_checkouts_alone() {
    use std::os::unix::fs::{PermissionsExt, symlink};
    let machine = Machine::new();
    let trees = machine.app.join(".worktrees");
    for folder in [
        trees.join("a/src"),
        machine.temp.join("clone/.git"),
        machine.temp.join("plain/deep/clone/.git"),
        machine.temp.join("links"),
        machine.temp.join("locked"),
        machine.temp.join("around/locked"),
    ] {
        std::fs::create_dir_all(folder).unwrap();
    }
    std::fs::write(trees.join("a/.git"), "gitdir: x").unwrap();
    std::fs::write(machine.temp.join("file"), "").unwrap();
    symlink(trees.join("a"), machine.temp.join("links/a")).unwrap();
    symlink(trees.join("a/src"), machine.temp.join("plain/.git")).unwrap();
    let lock = |mode| {
        for folder in ["locked", "around/locked"] {
            let mode = std::fs::Permissions::from_mode(mode);
            std::fs::set_permissions(machine.temp.join(folder), mode).unwrap();
        }
    };
    lock(0o000);
    machine.check(&[
        ("rm -rf APP/.worktrees", false),
        ("rm -rf APP/.worktrees/a", false),
        ("rm -rf APP/.worktrees/a/", false),
        ("rm -rf APP/dist APP/.worktrees/a", false),
        ("rm -rf APP/.worktrees/a/src", true),
        ("rm -rf APP/.worktrees/gone", true),
        ("rm -rf TEMP/clone", false),
        ("rm APP/.worktrees/a/.git", false),
        ("rm -rf TEMP/clone/.git", false),
        ("rm -rf TEMP/clone/.GIT/", false),
        ("rm -rf TEMP/plain/.git/", false),
        ("rm TEMP/clone/.git/index.lock", true),
        ("rm -rf TEMP/plain/deep", false),
        ("rm -rf TEMP/links/a/", false),
        ("rm -rf TEMP/links/a", true),
        ("rm -rf TEMP/links", true),
        ("rm TEMP/file", true),
        ("rm -rf TEMP/locked", false),
        ("rm -rf TEMP/around", false),
    ]);
    lock(0o755);
}

#[test]
fn a_working_folder_that_holds_the_home_folder_is_not_a_safe_place() {
    let machine = Machine::new();
    let base = machine.home.parent().unwrap();
    for working in [Path::new("/"), base, &machine.home, Path::new("/not/there")] {
        let runs = |command| machine.may_run(command, false, working);
        assert!(!runs("rm -rf HOME/x"), "{working:?}");
        assert!(runs("rm -rf TEMP/x"), "{working:?}");
    }
    let in_temp = machine.temp.join("a b");
    assert!(machine.may_run("rm -rf 'TEMP/a b/x'", false, &in_temp));
    for command in ["rm -rf 'TEMP/a b'", "rm -rf 'TEMP/a b/.git'"] {
        assert!(!machine.may_run(command, false, &in_temp), "{command}");
    }
}

#[test]
fn a_reported_delete_that_the_text_does_not_show_is_unclear() {
    let machine = Machine::new();
    let runs = |command, flagged| machine.may_run(command, flagged, &machine.app);
    assert!(runs("echo hi", false));
    assert!(!runs("echo hi", true));
    assert!(runs("rm -rf APP/dist", true));
}
