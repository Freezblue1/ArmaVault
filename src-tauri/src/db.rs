//! Thin SQLite bridge: one connection, raw queries in, JSON rows out.
//! All business logic lives in the TypeScript core.

use rusqlite::types::{Value, ValueRef};
use rusqlite::{params_from_iter, Connection, MAIN_DB};
use serde::Serialize;
use serde_json::{Map, Value as Json};
use std::sync::Mutex;

pub struct DbState(pub Mutex<Option<Connection>>);

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ExecuteResult {
    pub changes: u64,
    pub last_insert_rowid: i64,
}

pub fn open_connection(path: &str) -> Result<Connection, String> {
    let c = Connection::open(path).map_err(|e| e.to_string())?;
    if path != ":memory:" {
        c.pragma_update(None, "journal_mode", "WAL").map_err(|e| e.to_string())?;
    }
    c.pragma_update(None, "foreign_keys", "ON").map_err(|e| e.to_string())?;
    Ok(c)
}

fn to_sql_value(v: &Json) -> Result<Value, String> {
    Ok(match v {
        Json::Null => Value::Null,
        Json::Bool(b) => Value::Integer(i64::from(*b)),
        Json::Number(n) => match n.as_i64() {
            Some(i) => Value::Integer(i),
            None => Value::Real(n.as_f64().ok_or("number out of range")?),
        },
        Json::String(s) => Value::Text(s.clone()),
        Json::Array(items) => Value::Blob(
            items
                .iter()
                .map(|x| x.as_u64().filter(|b| *b <= 255).map(|b| b as u8).ok_or("blob items must be bytes"))
                .collect::<Result<Vec<u8>, _>>()?,
        ),
        Json::Object(_) => return Err("unsupported parameter type: object".into()),
    })
}

fn to_params(params: &[Json]) -> Result<Vec<Value>, String> {
    params.iter().map(to_sql_value).collect()
}

fn to_json(v: ValueRef<'_>) -> Json {
    match v {
        ValueRef::Null => Json::Null,
        ValueRef::Integer(i) => Json::from(i),
        ValueRef::Real(f) => serde_json::Number::from_f64(f).map(Json::Number).unwrap_or(Json::Null),
        ValueRef::Text(t) => Json::String(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(b) => Json::Array(b.iter().map(|x| Json::from(*x)).collect()),
    }
}

pub fn query_rows(c: &Connection, sql: &str, params: &[Json]) -> Result<Vec<Map<String, Json>>, String> {
    let mut stmt = c.prepare(sql).map_err(|e| e.to_string())?;
    let names: Vec<String> = stmt.column_names().map(|s| s.to_string()).collect();
    let mut rows = stmt.query(params_from_iter(to_params(params)?)).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let mut m = Map::with_capacity(names.len());
        for (i, name) in names.iter().enumerate() {
            m.insert(name.clone(), to_json(row.get_ref(i).map_err(|e| e.to_string())?));
        }
        out.push(m);
    }
    Ok(out)
}

pub fn execute_sql(c: &Connection, sql: &str, params: &[Json]) -> Result<ExecuteResult, String> {
    let changes = c
        .execute(sql, params_from_iter(to_params(params)?))
        .map_err(|e| e.to_string())?;
    Ok(ExecuteResult { changes: changes as u64, last_insert_rowid: c.last_insert_rowid() })
}

pub fn backup_to(c: &Connection, dest: &str) -> Result<(), String> {
    c.backup(MAIN_DB, dest, None::<fn(rusqlite::backup::Progress)>).map_err(|e| e.to_string())
}

pub fn fts5_available(c: &Connection) -> bool {
    c.execute_batch("CREATE VIRTUAL TABLE temp.__fts5_check USING fts5(x); DROP TABLE temp.__fts5_check;")
        .is_ok()
}

fn with_conn<T>(state: &DbState, f: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
    let guard = state.0.lock().map_err(|_| "database lock poisoned".to_string())?;
    let c = guard.as_ref().ok_or("database is not open")?;
    f(c)
}

#[tauri::command(async)]
pub fn db_open(state: tauri::State<'_, DbState>, path: String) -> Result<(), String> {
    let c = open_connection(&path)?;
    if !fts5_available(&c) {
        return Err("this SQLite build lacks FTS5".into());
    }
    *state.0.lock().map_err(|_| "database lock poisoned".to_string())? = Some(c);
    Ok(())
}

#[tauri::command(async)]
pub fn db_query(state: tauri::State<'_, DbState>, sql: String, params: Vec<Json>) -> Result<Vec<Map<String, Json>>, String> {
    with_conn(&state, |c| query_rows(c, &sql, &params))
}

#[tauri::command(async)]
pub fn db_execute(state: tauri::State<'_, DbState>, sql: String, params: Vec<Json>) -> Result<ExecuteResult, String> {
    with_conn(&state, |c| execute_sql(c, &sql, &params))
}

#[tauri::command(async)]
pub fn db_exec(state: tauri::State<'_, DbState>, sql: String) -> Result<(), String> {
    with_conn(&state, |c| c.execute_batch(&sql).map_err(|e| e.to_string()))
}

#[tauri::command(async)]
pub fn db_backup(app: tauri::AppHandle, state: tauri::State<'_, DbState>, dest: String) -> Result<(), String> {
    crate::backup::may_copy_db(&app, std::path::Path::new(&dest))?;
    with_conn(&state, |c| backup_to(c, &dest))
}

#[tauri::command(async)]
pub fn db_close(state: tauri::State<'_, DbState>) -> Result<(), String> {
    state.0.lock().map_err(|_| "database lock poisoned".to_string())?.take();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn mem() -> Connection {
        let c = open_connection(":memory:").unwrap();
        c.execute_batch("CREATE TABLE t (i INTEGER, r REAL, s TEXT, n TEXT, b BLOB)").unwrap();
        c
    }

    #[test]
    fn maps_each_column_type_to_json() {
        let c = mem();
        execute_sql(&c, "INSERT INTO t VALUES (?, ?, ?, ?, ?)", &[json!(7), json!(1.5), json!("Tiger"), json!(null), json!([1, 2])]).unwrap();
        let rows = query_rows(&c, "SELECT * FROM t", &[]).unwrap();
        assert_eq!(rows.len(), 1);
        let r = &rows[0];
        assert_eq!(r["i"], json!(7));
        assert_eq!(r["r"], json!(1.5));
        assert_eq!(r["s"], json!("Tiger"));
        assert_eq!(r["n"], json!(null));
        assert_eq!(r["b"], json!([1, 2]));
    }

    #[test]
    fn binds_params_and_reports_changes() {
        let c = mem();
        let res = execute_sql(&c, "INSERT INTO t (s) VALUES (?), (?)", &[json!("a"), json!(true)]).unwrap();
        assert_eq!(res.changes, 2);
        assert_eq!(res.last_insert_rowid, 2);
        let rows = query_rows(&c, "SELECT s FROM t WHERE s = ?", &[json!("a")]).unwrap();
        assert_eq!(rows.len(), 1);
        let rows = query_rows(&c, "SELECT s FROM t WHERE s = 1", &[]).unwrap();
        assert_eq!(rows.len(), 1, "bool binds as 1");
    }

    #[test]
    fn rollback_discards_writes() {
        let c = mem();
        c.execute_batch("BEGIN IMMEDIATE").unwrap();
        execute_sql(&c, "INSERT INTO t (s) VALUES ('x')", &[]).unwrap();
        c.execute_batch("ROLLBACK").unwrap();
        assert!(query_rows(&c, "SELECT * FROM t", &[]).unwrap().is_empty());
    }

    #[test]
    fn rejects_unsupported_param_types() {
        let c = mem();
        assert!(execute_sql(&c, "INSERT INTO t (s) VALUES (?)", &[json!({"a": 1})]).is_err());
    }

    #[test]
    fn backup_produces_a_readable_copy() {
        let dir = tempfile::tempdir().unwrap();
        let src = open_connection(dir.path().join("a.db").to_str().unwrap()).unwrap();
        src.execute_batch("CREATE TABLE x (v TEXT); INSERT INTO x VALUES ('kept')").unwrap();
        let dest = dir.path().join("copy.db");
        backup_to(&src, dest.to_str().unwrap()).unwrap();
        let copy = open_connection(dest.to_str().unwrap()).unwrap();
        let rows = query_rows(&copy, "SELECT v FROM x", &[]).unwrap();
        assert_eq!(rows[0]["v"], json!("kept"));
    }

    #[test]
    fn fts5_is_available() {
        let c = mem();
        assert!(fts5_available(&c));
    }
}
