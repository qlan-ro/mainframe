use super::*;

#[test]
fn a_name_that_is_no_toml_key_still_names_its_server() {
    let named = ["plain", "dot.ted", "sp ace \"q\""].map(str::to_owned);
    let entry = without_servers(&named).unwrap();
    let parsed: toml::Table = entry.parse().unwrap();
    let servers = parsed["mcp_servers"].as_table().unwrap();
    assert_eq!(servers.len(), named.len());
    for name in named {
        assert_eq!(servers[&name]["enabled"], toml::Value::from(false));
    }
    assert_eq!(without_servers(&[]), None);
}

#[test]
fn only_the_names_of_other_servers_are_taken_and_a_missing_list_is_an_error() {
    let server = json!({ "command": "x", "env": { "KEY": "secret" } });
    let read = json!({ "config": { "mcp_servers": { "mainframe": server, "mine": server } } });
    assert_eq!(names(read).unwrap(), ["mine"]);
    assert_eq!(
        names(json!({ "config": { "mcp_servers": {} } })).unwrap(),
        [""; 0]
    );
    assert!(names(json!({ "config": {} })).is_err());
}
