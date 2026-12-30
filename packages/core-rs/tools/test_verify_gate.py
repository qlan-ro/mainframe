from test_gate_conventions import ConventionTests
import tempfile
import unittest
from pathlib import Path

from verify_gate import scan_file
from verify_gate_files import preload, read_source, rust_files
from verify_gate_lexer import mask_code


class GateTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        (self.root / 'Cargo.toml').write_text('[package]\nname="fixture"\n')

    def write(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        return path

    def test_disabled_autodiscovery_flags_unregistered_sources(self):
        from verify_gate_sources import check_integration_sources

        self.write('crate/Cargo.toml', '[package]\nautotests=false\n'
                   '[[test]]\npath="tests/integration.rs"\n')
        self.write('crate/tests/integration.rs', 'mod registered;')
        self.write('crate/tests/registered.rs', '')
        orphan = self.write('crate/tests/orphan.rs', '')
        self.assertEqual(check_integration_sources(self.root), [
            f"{orphan.resolve()}: register this integration source in a test target",
        ])

    def test_disabled_autodiscovery_resolves_conventional_target_paths(self):
        from verify_gate_sources import check_integration_sources

        self.write('crate/Cargo.toml', '[package]\nautotests=false\n'
                   '[[test]]\nname="flat"\n[[test]]\nname="nested"\n')
        self.write('crate/tests/flat.rs', '')
        self.write('crate/tests/nested/main.rs', '')
        self.assertEqual(check_integration_sources(self.root), [])

    def test_explicit_test_module_and_its_descendant(self):
        self.write('src/lib.rs', '#[cfg(test)]\n#[path="support.rs"] mod checks;')
        parent = self.write('src/support.rs', 'mod child; fn check() { x.unwrap(); }')
        child = self.write('src/support/child.rs', 'fn check() { x.expect("test"); }')
        self.assertEqual(scan_file(parent), [])
        self.assertEqual(scan_file(child), [])

    def test_include_inside_inline_test_module(self):
        self.write('src/lib.rs', '#[cfg(test)] mod checks { include!("cases.rs"); }')
        path = self.write('src/cases.rs', 'fn check() { panic!("test"); }')
        self.assertEqual(scan_file(path), [])

    def test_fake_test_attribute_cannot_exempt_production_module(self):
        for fake in ['// #[cfg(test)] mod live;', 'const S: &str = "#[cfg(test)] mod live;";']:
            with self.subTest(fake=fake):
                self.write('src/lib.rs', fake + '\nmod live;')
                path = self.write('src/live.rs', 'fn run() { x.unwrap(); }')
                self.assertEqual(len(scan_file(path)), 1)

    def test_production_reference_prevents_shared_file_exemption(self):
        for declaration in ['#[path="shared.rs"] mod live;', 'include!("shared.rs");']:
            with self.subTest(declaration=declaration):
                self.write('src/lib.rs', '#[cfg(test)] mod checks { include!("shared.rs"); }\n' + declaration)
                path = self.write('src/shared.rs', 'fn run() { x.unwrap(); }')
                self.assertEqual(len(scan_file(path)), 1)

    def test_external_test_declaration_does_not_exempt_next_function(self):
        path = self.write('src/lib.rs', '#[cfg(test)] mod checks;\nfn run() { x.unwrap(); }')
        self.write('src/checks.rs', 'fn check() { x.unwrap(); }')
        self.assertEqual(len(scan_file(path)), 1)

    def test_inline_test_block_does_not_exempt_same_line_production(self):
        path = self.write('src/lib.rs', '#[cfg(test)] mod checks { fn t() { x.unwrap(); } } fn run() { x.unwrap(); }')
        self.assertEqual(len(scan_file(path)), 1)

    def test_raw_literals_and_comments_cannot_declare_test_sources(self):
        self.write('src/lib.rs', 'const S: &str = r##"#[cfg(test)] mod checks { include!("live.rs"); }"##;\n'
                   '/* #[cfg(test)] #[path="live.rs"] mod checks; */\nmod live;')
        path = self.write('src/live.rs', 'fn run() { x.unwrap(); }')
        self.assertEqual(len(scan_file(path)), 1)

    def test_attribute_order_and_raw_path_are_supported(self):
        self.write('src/lib.rs', '#[path=r#"support.rs"#]\n#[cfg(test)] pub(crate) mod checks;')
        path = self.write('src/support.rs', 'fn check() { x.unwrap(); }')
        self.assertEqual(scan_file(path), [])

    def test_nested_default_modules_and_include_chain_inherit_test_scope(self):
        self.write('src/lib.rs', '#[cfg(test)] mod checks;')
        self.write('src/checks/mod.rs', 'mod nested;')
        self.write('src/checks/nested.rs', 'include!("cases.rs");')
        path = self.write('src/checks/cases.rs', 'fn check() { x.unwrap(); }')
        self.assertEqual(scan_file(path), [])

    def test_production_tests_directory_and_undeclared_sibling_are_not_exempt(self):
        self.write('src/lib.rs', '#[cfg(test)] mod checks; mod tests;')
        self.write('src/checks/mod.rs', '')
        for name in ['src/tests.rs', 'src/checks/orphan.rs']:
            path = self.write(name, 'fn run() { x.unwrap(); }')
            self.assertEqual(len(scan_file(path)), 1)

    def test_braces_in_literals_do_not_end_inline_test_scope(self):
        path = self.write('src/lib.rs', '#[cfg(test)] mod checks {\n'
                          'fn test() { let s = "}"; let c = \'}\'; x.unwrap(); }\n' +
                          '}\nfn run() { x.unwrap(); }')
        self.assertEqual(len(scan_file(path)), 1)

    def test_unsafe_and_other_always_forbidden_patterns_stay_forbidden(self):
        self.write('src/lib.rs', '#[cfg(test)] #[path="support.rs"] mod checks;')
        path = self.write('src/support.rs', 'fn check() { unsafe { x(); } todo!(); x.unwrap(); }')
        violations = scan_file(path)
        self.assertEqual(len(violations), 2)
        self.assertTrue(any('`unsafe`' in message for message in violations))
        self.assertTrue(any('`todo!(`' in message for message in violations))

    def test_integration_test_exemption_keeps_unsafe_forbidden(self):
        path = self.write('tests/integration.rs', 'fn check() { x.unwrap(); unsafe { x(); } }')
        violations = scan_file(path)
        self.assertEqual(len(violations), 1)
        self.assertIn('`unsafe`', violations[0])

    def test_test_include_cannot_exempt_the_production_crate_root(self):
        path = self.write('src/lib.rs', '#[cfg(test)] mod checks { include!("lib.rs"); }\n'
                          'fn run() { x.unwrap(); }')
        self.assertEqual(len(scan_file(path)), 1)

    def test_field_and_variant_attributes_do_not_exempt_following_impl(self):
        for attr in ['#[cfg(test)]', '#[cfg(any(test, feature = "test-support"))]']:
            for declaration in ['struct S { ATTR field: u8, }', 'enum S { ATTR Variant, }',
                                'struct S { ATTR field: u8 }', 'struct S { ATTR field: Result<A, B>, }', 'fn make() { S { ATTR field: value.unwrap(), } }']:
                path = self.write('src/example.rs', declaration.replace('ATTR', attr) +
                                  '\nimpl S { fn run() { value.unwrap(); } }')
                self.assertEqual(len(scan_file(path)), 1)

    def test_item_attributes_exempt_module_function_and_impl(self):
        for item in ['mod tests { fn run() { value.unwrap(); } }',
                     'fn run() { value.unwrap(); }', 'impl S { fn run() { value.unwrap(); } }']:
            path = self.write('src/example.rs', '#[cfg(test)] ' + item)
            self.assertEqual(scan_file(path), [])

    def test_literals_are_blanked_in_place(self):
        cases = {
            'a(b"x\\"y", br#"q"z"#, r"w")': 'a(       ,          ,     )',
            "f::<'a>('b', '\\'', b'c')": "f::<'a>(   ,     ,     )",
            'x /* a /* b */ c */ y // z': 'x ' + ' ' * 17 + ' y ' + ' ' * 4,
            'bar"s" r#raw': 'bar    r#raw',
            '"open\nend': '     \n   ',
        }
        for source, expected in cases.items():
            with self.subTest(source=source):
                self.assertEqual(mask_code(source), expected)

    def test_preloaded_tree_reports_the_same_files_and_text(self):
        source = self.write('src/a/deep.rs', 'fn a() {}\r\n')
        self.write('target/skipped.rs', 'fn b() {}')
        self.write('src/notes.md', 'text')
        root = self.root.resolve()
        before = (rust_files(root), read_source(source.resolve()))
        preload(root)
        self.assertEqual((rust_files(root), read_source(source.resolve())), before)
        self.assertEqual(before, ([source.resolve()], 'fn a() {}\n'))

    def test_last_field_without_comma_keeps_its_parent_closing_brace(self):
        from verify_gate_rules import measured_lines
        path = self.write('src/example.rs', 'struct S {\n#[cfg(test)]\nfield: u8\n}\n')
        self.assertEqual(measured_lines(path, set()), 2)


if __name__ == '__main__':
    unittest.main()
