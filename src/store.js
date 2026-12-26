import { z } from 'zod';

export const content = z.object({
  project: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(1).max(160),
  context: z.string().trim().min(1).max(4000),
  action: z.string().trim().min(1).max(4000),
  decision: z.string().trim().min(1).max(4000),
  result: z.string().trim().min(1).max(4000)
});
const uuid = z.string().uuid();
const unpack = row => ({ ...row, content: JSON.parse(row.content) });

const projectExpr = "coalesce(json_extract(content,'$.project'),'未分類')";
const latest = "NOT EXISTS (SELECT 1 FROM entries n WHERE n.story_id=e.story_id AND n.status='approved' AND n.version>e.version)";
export const operations = {
  list_projects: {
    description: 'List project names with current approved stories or pending drafts.',
    schema: z.object({}),
    async run(db) {
      const {results}=await db.prepare(`SELECT DISTINCT ${projectExpr} AS project FROM entries e
        WHERE status='pending' OR (status='approved' AND ${latest}) ORDER BY project`).all();
      return results.map(row=>row.project);
    }
  },
  search_stories: {
    description: 'Search latest confirmed stories. Use before drafting; pass cursor from nextCursor to continue.',
    schema: z.object({ query: z.string().max(250).default(''), project: z.string().max(120).default(''), cursor: z.string().default('') }),
    async run(db, { query, project, cursor }) {
      const { results } = await db.prepare(`SELECT e.* FROM entries e WHERE status='approved'
        AND NOT EXISTS (SELECT 1 FROM entries n WHERE n.story_id=e.story_id AND n.status='approved' AND n.version>e.version)
        AND (?='' OR ${projectExpr}=?) AND instr(lower(content),lower(?))>0 AND story_id>? ORDER BY story_id LIMIT 31`).bind(project,project,query,cursor).all();
      return { items: results.slice(0,30).map(unpack), nextCursor: results.length>30 ? results[29].story_id : null };
    }
  },
  list_drafts: {
    description: 'List pending drafts for review.',
    schema: z.object({ project: z.string().max(120).default(''), cursor: z.string().default('') }),
    async run(db, {cursor,project}) {
      const {results} = await db.prepare(`SELECT * FROM entries WHERE status='pending' AND (?='' OR ${projectExpr}=?) AND id>? ORDER BY id LIMIT 31`).bind(project,project,cursor).all();
      return {items:results.slice(0,30).map(unpack), nextCursor:results.length>30 ? results[29].id : null};
    }
  },
  submit_draft: {
    description: 'Submit a pending draft. Generate a unique UUID draftId once per submission and reuse it on retry. For updates include the current storyId and baseVersion. Never approves.',
    schema: z.object({ draftId:uuid, storyId:uuid.optional(), baseVersion:z.number().int().nonnegative().default(0), content }),
    async run(db, {draftId,storyId,baseVersion,content}) {
      if (Boolean(storyId) !== (baseVersion>0)) throw Error('更新故事需要 storyId 與目前版本。');
      if(storyId && !content.project){
        const base=await db.prepare("SELECT content FROM entries WHERE story_id=? AND version=? AND status='approved'").bind(storyId,baseVersion).first();
        if(base) content.project=JSON.parse(base.content).project;
      }
      const data = JSON.stringify(content);
      const target = storyId || draftId;
      await db.prepare(`INSERT INTO entries(id,story_id,version,content)
        SELECT ?,?,?,? WHERE ?=(SELECT coalesce(max(version),0) FROM entries WHERE story_id=? AND status='approved')
        ON CONFLICT(id) DO NOTHING`).bind(draftId,target,baseVersion+1,data,baseVersion,target).run();
      const row = await db.prepare('SELECT * FROM entries WHERE id=?').bind(draftId).first();
      if (!row || row.story_id!==target || row.version!==baseVersion+1 || row.content!==data) throw Error('草稿識別碼或故事版本衝突，請重新查詢。');
      return unpack(row);
    }
  },
  revise_draft: {
    description: 'Revise an existing pending draft before presenting it again for confirmation.',
    schema: z.object({ draftId:uuid, revision:z.number().int().positive(), content }),
    async run(db,{draftId,revision,content}) {
      const row = await db.prepare("UPDATE entries SET content=json_patch(content,?),revision=revision+1 WHERE id=? AND revision=? AND status='pending' RETURNING *")
        .bind(JSON.stringify(content),draftId,revision).first();
      if (!row) throw Error('草稿已變更，請重新載入。');
      return unpack(row);
    }
  },
  review_draft: {
    description: 'Apply only the user’s explicit approval or skip decision for this specific draft. Approve only the revision shown to the user.',
    schema: z.object({ draftId:uuid, revision:z.number().int().positive(), decision:z.enum(['approved','skipped']) }),
    async run(db,{draftId,revision,decision}) {
      const row = await db.prepare(`UPDATE entries SET status=?, reviewed=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE id=? AND revision=? AND status='pending' AND (?='skipped' OR NOT EXISTS
        (SELECT 1 FROM entries n WHERE n.story_id=entries.story_id AND n.status='approved' AND n.version>=entries.version))
        RETURNING *`).bind(decision,draftId,revision,decision).first();
      if (row) return unpack(row);
      const existing=await db.prepare('SELECT * FROM entries WHERE id=?').bind(draftId).first();
      if(existing?.status===decision && existing.revision===revision) return unpack(existing);
      throw Error('草稿不存在、已處理或版本過期。請重新查詢最新故事。');
    }
  }
};
