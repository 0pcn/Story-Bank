use serde_json::{json, Value as V};
use wasm_bindgen::prelude::*;

#[wasm_bindgen(module = "/bridge/database.js")]
extern "C" {
    #[wasm_bindgen(catch)]
    async fn query(db: &JsValue, sql: &str, args: &str) -> Result<JsValue, JsValue>;
}

type ResultV = Result<V, String>;
const TOOLS: &str = include_str!("tools.json");
const PROJECT: &str = "coalesce(json_extract(content,'$.project'),'未分類')";
const LATEST: &str = "NOT EXISTS (SELECT 1 FROM entries n WHERE n.story_id=e.story_id AND n.status='approved' AND n.version>e.version)";
const PROMPT: &str = "使用已授權的工作摘要。先查重，再提交待審草稿。只有使用者明確確認指定版本才能核准。排程只送審。";

async fn rows(db: &JsValue, sql: &str, args: V) -> Result<Vec<V>, String> {
    let raw = query(db, sql, &args.to_string())
        .await
        .map_err(|_| "資料庫操作失敗")?;
    serde_json::from_str(&raw.as_string().unwrap_or_default()).map_err(|e| e.to_string())
}
fn unpack(mut row: V) -> ResultV {
    row["content"] = serde_json::from_str(row["content"].as_str().ok_or("缺少內容")?)
        .map_err(|e| e.to_string())?;
    Ok(row)
}
fn text<'a>(a: &'a V, k: &str, max: usize) -> Result<&'a str, String> {
    let s = a[k].as_str().ok_or_else(|| format!("缺少 {k}"))?;
    if s.encode_utf16().count() > max {
        return Err(format!("{k} 過長"));
    }
    Ok(s)
}
fn identifier(a: &V, k: &str) -> Result<String, String> {
    let s = text(a, k, 36)?;
    if s.len() != 36 || uuid::Uuid::parse_str(s).is_err() {
        return Err(format!("無效的 {k}"));
    }
    Ok(s.into())
}
async fn tool(db: &JsValue, name: &str, a: &V) -> ResultV {
    if name == "list_projects" {
        let sql=format!("SELECT DISTINCT {PROJECT} AS project FROM entries e WHERE status='pending' OR (status='approved' AND {LATEST}) ORDER BY project");
        return Ok(V::Array(
            rows(db, &sql, json!([]))
                .await?
                .into_iter()
                .map(|r| r["project"].clone())
                .collect(),
        ));
    }
    if matches!(name, "list_drafts" | "search_stories") {
        let opt = |k, max| {
            if a.get(k).is_none() {
                Ok("")
            } else {
                text(a, k, max)
            }
        };
        let project = opt("project", 120)?;
        let cursor = opt("cursor", usize::MAX)?;
        let (sql, args, key) = if name == "list_drafts" {
            (format!("SELECT * FROM entries WHERE status='pending' AND (?='' OR {PROJECT}=?) AND id>? ORDER BY id LIMIT 31"),json!([project,project,cursor]),"id")
        } else {
            (format!("SELECT e.* FROM entries e WHERE status='approved' AND {LATEST} AND (?='' OR {PROJECT}=?) AND instr(lower(content),lower(?))>0 AND story_id>? ORDER BY story_id LIMIT 31"),json!([project,project,opt("query",250)?,cursor]),"story_id")
        };
        let page = rows(db, &sql, args).await?;
        let next = if page.len() > 30 {
            page[29][key].clone()
        } else {
            V::Null
        };
        return Ok(
            json!({"items":page.into_iter().take(30).map(unpack).collect::<Result<Vec<_>,_>>()?,"nextCursor":next}),
        );
    }
    let id = identifier(a, "draftId")?;
    let revision = || {
        a["revision"]
            .as_i64()
            .filter(|n| *n > 0)
            .ok_or("無效的 revision")
    };
    let lookup = "SELECT * FROM entries WHERE id=?";
    if name == "review_draft" {
        let r = revision()?;
        let decision = text(a, "decision", 10)?;
        if !matches!(decision, "approved" | "skipped") {
            return Err("無效的決策".into());
        }
        let sql="UPDATE entries SET status=?,reviewed=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND revision=? AND status='pending' AND (?='skipped' OR NOT EXISTS (SELECT 1 FROM entries n WHERE n.story_id=entries.story_id AND n.status='approved' AND n.version>=entries.version)) RETURNING *";
        if let Some(row) = rows(db, sql, json!([decision, id, r, decision]))
            .await?
            .pop()
        {
            return unpack(row);
        }
        let row = rows(db, lookup, json!([id]))
            .await?
            .pop()
            .ok_or("草稿不存在")?;
        if row["status"] == decision && row["revision"] == r {
            return unpack(row);
        }
        return Err("草稿已處理或版本過期".into());
    }
    let mut content = json!({});
    for (k, max) in [
        ("project", 120),
        ("title", 160),
        ("context", 4000),
        ("action", 4000),
        ("decision", 4000),
        ("result", 4000),
    ] {
        if k == "project" && a["content"].get(k).is_none() {
            continue;
        }
        let s = text(&a["content"], k, usize::MAX)?.trim();
        if s.is_empty() || s.encode_utf16().count() > max {
            return Err(format!("無效的 {k}"));
        }
        content[k] = json!(s);
    }
    if name == "revise_draft" {
        let sql="UPDATE entries SET content=json_patch(content,?),revision=revision+1 WHERE id=? AND revision=? AND status='pending' RETURNING *";
        return unpack(
            rows(db, sql, json!([content.to_string(), id, revision()?]))
                .await?
                .pop()
                .ok_or("草稿已變更，請重新載入")?,
        );
    }
    if name != "submit_draft" {
        return Err("未知工具".into());
    }
    let base = match a.get("baseVersion") {
        None => 0,
        Some(v) => v
            .as_i64()
            .filter(|v| *v >= 0 && *v < i64::MAX)
            .ok_or("無效版本")?,
    };
    let updating = a.get("storyId").is_some();
    if updating != (base > 0) {
        return Err("更新故事需要 storyId 與目前版本".into());
    }
    let target = if updating {
        identifier(a, "storyId")?
    } else {
        id.clone()
    };
    if updating && content.get("project").is_none() {
        if let Some(row) = rows(
            db,
            "SELECT content FROM entries WHERE story_id=? AND version=? AND status='approved'",
            json!([target, base]),
        )
        .await?
        .pop()
        {
            if let Some(p) = unpack(row)?["content"].get("project") {
                content["project"] = p.clone()
            }
        }
    }
    rows(db,"INSERT INTO entries(id,story_id,version,content) SELECT ?,?,?,? WHERE ?=(SELECT coalesce(max(version),0) FROM entries WHERE story_id=? AND status='approved') ON CONFLICT(id) DO NOTHING",json!([id,target,base+1,content.to_string(),base,target])).await?;
    let row = unpack(
        rows(db, lookup, json!([id]))
            .await?
            .pop()
            .ok_or("故事版本衝突")?,
    )?;
    if row["story_id"] != target || row["version"] != base + 1 || row["content"] != content {
        return Err("草稿識別碼或版本衝突".into());
    }
    Ok(row)
}
#[wasm_bindgen]
pub async fn rpc(db: JsValue, body: String) -> String {
    let error = |id: &V, code: i32, msg: &str| {
        json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":msg}}).to_string()
    };
    let q: V = match serde_json::from_str(&body) {
        Ok(v) => v,
        Err(_) => return error(&V::Null, -32700, "Parse error"),
    };
    let id = &q["id"];
    let p = &q["params"];
    if q["jsonrpc"] != "2.0" || !q["method"].is_string() {
        return error(id, -32600, "Invalid request");
    }
    if q.get("id").is_none() {
        return String::new();
    }
    let result = match q["method"].as_str().unwrap() {
        "initialize" => {
            let requested = p["protocolVersion"].as_str().unwrap_or("");
            let version = match requested {
                "2025-03-26" | "2025-06-18" | "2025-11-25" => requested,
                _ => "2025-11-25",
            };
            json!({"protocolVersion":version,"serverInfo":{"name":"story-bank","version":"2.0.0"},"capabilities":{"tools":{},"prompts":{}},"instructions":PROMPT})
        }
        "ping" => json!({}),
        "prompts/list" => {
            json!({"prompts":[{"name":"capture_story","description":"從目前工作內容整理一則待審故事"}]})
        }
        "prompts/get" if p["name"] == "capture_story" => {
            json!({"messages":[{"role":"user","content":{"type":"text","text":PROMPT}}]})
        }
        "tools/list" => json!({"tools":serde_json::from_str::<V>(TOOLS).unwrap()}),
        "tools/call" => match tool(&db, p["name"].as_str().unwrap_or(""), &p["arguments"]).await {
            Ok(v) => json!({"content":[{"type":"text","text":v.to_string()}]}),
            Err(e) => json!({"isError":true,"content":[{"type":"text","text":e}]}),
        },
        _ => return error(id, -32601, "Method not found"),
    };
    json!({"jsonrpc":"2.0","id":id,"result":result}).to_string()
}
