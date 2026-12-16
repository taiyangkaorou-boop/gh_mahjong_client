import { useEffect, useRef, useState } from "preact/hooks";
import type { MatchRef } from "./match_history";
import { loadHistory, openShare, setFavorite, setShare } from "./match_history";

function useOperation() {
  const [pending, setPending] = useState(false);
  const [message, say] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function run(job: (signal: AbortSignal) => Promise<void>) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller; setPending(true); say("");
    try { await job(controller.signal); }
    catch (e) { if (!controller.signal.aborted) say(e instanceof Error ? e.message : "操作未完成"); }
    finally { if (!controller.signal.aborted) { active.current = null; setPending(false); } }
  }
  return { pending, message, run, say };
}

export function ArchiveSearch({ token, favorites, toggle, open }: {
  token: string; favorites: boolean; toggle: (value: boolean) => void; open: (match: MatchRef) => void;
}) {
  const [code, setCode] = useState("");
  const { run, pending, message } = useOperation();
  return <>
    <div class="archive-tools">
      <button aria-pressed={!favorites} onClick={() => toggle(false)}>最近对局</button>
      <button aria-pressed={favorites} onClick={() => toggle(true)}>我的收藏</button>
      <form class="inline-form" onSubmit={e => {
        e.preventDefault();
        void run(async signal => {
          const match = await openShare(token, signal, code.trim());
          if (!signal.aborted) open(match);
        });
      }}>
        <input value={code} onInput={e => setCode(e.currentTarget.value)} aria-label="分享码" maxLength={32}
          autoComplete="off" spellcheck={false} placeholder="输入分享码" />
        <button disabled={pending || !code.trim()}>打开分享</button>
      </form>
    </div>
    {message && <p role="alert">{message}</p>}
  </>;
}

export function ArchiveActions({ match, token }: { match: MatchRef; token: string }) {
  // 从结算页打开时只有盘号。先查出本人已有的授权，避免重新进来时误换分享码。
  const direct = match.seat === undefined;
  const [summary, setSummary] = useState<MatchRef>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!direct) return;
    const controller = new AbortController();
    loadHistory(token, controller.signal).then(rows => {
      if (controller.signal.aborted) return;
      const found = rows.find(row => row.match_id === match.match_id);
      if (found) setSummary(found);
      else setFailed(true);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [direct, match.match_id, token, attempt]);
  if (direct && !summary) return failed ?
    <button onClick={() => { setFailed(false); retry(n => n + 1); }}>重新读取收藏与分享状态</button> :
    <p role="status">正在读取收藏与分享状态…</p>;
  return <SavedActions match={summary ?? match} token={token} />;
}

function SavedActions({ match, token }: { match: MatchRef; token: string }) {
  const [saved, save] = useState(!!match.favorite);
  const [issued, issue] = useState(!!match.has_share);
  const [code, setCode] = useState("");
  const { run, pending, message, say } = useOperation();
  function share(revoke: boolean) {
    void run(async signal => {
      const next = await setShare(token, signal, match.match_id, revoke);
      if (signal.aborted) return;
      setCode(next); issue(!revoke);
      say(revoke ? "分享已撤销" : "持码登录用户可查看四家，请妥善保管分享码");
    });
  }
  return <>
    <div class="archive-tools">
      <button disabled={pending} onClick={() => void run(async signal => {
        await setFavorite(token, signal, match, !saved);
        if (signal.aborted) return;
        save(!saved); say(saved ? "已取消收藏" : "已收藏");
      })}>{saved ? "取消收藏" : "收藏牌谱"}</button>
      {!match.shared && match.can_share &&
        <button disabled={pending} onClick={() => share(issued)}>{issued ? "撤销分享" : "生成分享码"}</button>}
      {match.shared && <small>分享者撤销后，该牌谱将无法重新读取。</small>}
      {code && <><code class="share-code">{code}</code>
        <button onClick={async () => {
          try { await navigator.clipboard.writeText(code); say("已复制分享码"); }
          catch { say("请选中分享码手动复制"); }
        }}>复制</button></>}
    </div>
    {message && <p role="status">{message}</p>}
  </>;
}
