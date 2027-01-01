// ============ 環境変数(テスト・サンドボックス用) ============
// CCCN_HOME            : データディレクトリ上書き(既定 ~/.ccc-notifier)
// CCCN_CLAUDE_SETTINGS : Claude settings.json パス上書き(既定 ~/.claude/settings.json)
// CCCN_DRY_RUN=1       : 通知を実送信せず、送信ペイロードを CCCN_HOME/last-notify.json に書く
// CCCN_CODEX_HOME      : Codex ホーム上書き(既定 ~/.codex)

export interface TokenBuckets {
  input: number;        // usage.input_tokens
  output: number;       // usage.output_tokens
  cacheWrite5m: number; // usage.cache_creation.ephemeral_5m_input_tokens
  cacheWrite1h: number; // usage.cache_creation.ephemeral_1h_input_tokens
  cacheRead: number;    // usage.cache_read_input_tokens
}

// 合計の内数。段階料金のモデルだけ、長文リクエスト分を集計中に保持する。
export type UsageByModel = Record<string, TokenBuckets & { longPrompt?: TokenBuckets }>; // key: message.model (例 "claude-fable-5")

// history レコードの利用元識別子。既定は cli(旧レコード後方互換の解釈も含む)。
// desktop = Claude/Codex デスクトップアプリ、vscode = Codex VS Code 拡張、
// claude-code = Codex rollout に originator "Claude Code" が記録されたケース、
// chrome-extension = Codex Chrome 拡張、other = 未知の originator。
export type Surface = "cli" | "desktop" | "vscode" | "claude-code" | "chrome-extension" | "other";

export interface Cursor {
  offset: number;             // 処理済みバイトオフセット
  lastUuid: string | null;    // 整合性検証用
  lastTs: string | null;      // フルリスキャン時の下限(これ以前の行はスキップ)
  seenMessageKeys: string[];  // 直近の "messageId:requestId"(最大500・リングバッファ)
  codexTotals?: { input: number; cached: number; output: number }; // Codex rollout の total_token_usage 累積スナップショット(逐次差分集計用)。Claude transcript では常に undefined。
  // Codex rollout の session_meta.originator(生値)。session_meta はファイル先頭にしか現れないため、
  // 2回目以降の増分読み(offset > 0 からの再開)でも失わないようカーソル越しに持ち回る。
  // Claude transcript では常に undefined。
  codexOriginator?: string | null;
  // Codex rollout の直近 turn_context.model。ターン境界より後ろから再開した窓には turn_context が
  // 無く、モデル不明(単価不明=0円)になってしまうためカーソル越しに持ち回る。
  // Claude transcript では常に undefined。
  codexModel?: string | null;
}

export interface TurnAggregate {
  sessionId: string;
  main: UsageByModel;         // isSidechain !== true の集計
  sidechain: UsageByModel;    // isSidechain === true の集計
  apiCalls: number;           // 重複排除後の assistant メッセージ数
  prompt: string | null;      // 期間内の最後の「実ユーザープロンプト」全文
  cwd: string | null;
  gitBranch: string | null;
  firstTs: string | null;
  lastTs: string | null;
  newCursor: Cursor;
  /** Codex rollout の session_meta.originator(生値)。Claude 経路では常に undefined。 */
  originator?: string | null;
  /** session_meta.payload.source.subagent を持つ child rollout か。Claude 経路では常に undefined。 */
  isSubagentRollout?: boolean;
  /** session_meta.payload.forked_from_id を持つ fork 由来の rollout か。Claude 経路では常に undefined。 */
  isForkedRollout?: boolean;
  /** この集計で計上した token_count イベントの指紋(Codex 経路のみ)。Claude では常に undefined。 */
  codexEventKeys?: string[];
}

export interface TokenRates {  // 単位: USD / 100万トークン
  input: number; output: number;
  cacheWrite5m: number; cacheWrite1h: number; cacheRead: number;
}

export interface ModelPrice extends TokenRates {
  longPrompt?: { above: number; rates: TokenRates };
  source: 'builtin' | 'litellm';
}
export type PriceTable = Record<string, ModelPrice>; // key: モデルIDプレフィックス(最長一致)

export interface CostBreakdown {
  usd: number;
  byModel: Record<string, number>;
  unknownModels: string[];   // 単価が見つからずコスト0扱いにしたモデル
}

export interface FxResult { rate: number; source: 'live' | 'cache' | 'fixed'; fetchedAt: string; }

export interface TurnRecord {
  schemaVersion: 1;
  ts: string;                // ターン終了時刻(ISO8601)
  sessionId: string;
  project: string;           // cwd
  gitBranch: string | null;
  models: string[];
  tokens: TokenBuckets;      // main 合算
  sidechainTokens: TokenBuckets | null; // sidechain 合算(無ければ null)
  apiCalls: number;
  costUSD: number;           // 丸めず保存(表示時に丸める)
  costByModel?: Record<string, number>; // モデルID → そのターンの USD(main+sidechain 合算、丸めない)
  costJPY: number;
  fxRate: number;
  fxSource: 'live' | 'cache' | 'fixed';
  prompt: string;            // 全文(ローカルのみ)。null 時は ""
  promptRedacted?: true;     // history redact でプロンプトを消した印(取得できなかった空と区別する)
  ingest?: 'sweep' | 'scan'; // sweep(全リセット再構築)/ scan(hook非依存の増分取り込み)由来の記録の目印。hook 経由は付与しない(undefined)
  source?: 'codex';          // 無し = Claude Code(後方互換)。ingest と同じ流儀
  /** 利用元。欠損(旧レコード) = cli として読み取り側で解釈する(マイグレーション不要)。 */
  surface?: Surface;
  /** Codex rollout の session_meta.originator 生値。surface 正規化前の値を保持する(Claude では常に undefined)。 */
  originator?: string;
  /** valid Codex親turnと将来到着しうる検出台帳activityを結ぶ匿名HMAC key。UIへ表示しない。 */
  activityProjectionKey?: string;
  /** readerが検出台帳からpure mergeするruntime-only値。historyへは保存しない。 */
  subagentActivity?: {
    started: number;
    stopped: number;
    agentTypes: string[];
    usageStatus: 'partial' | 'unavailable';
  };
  /**
   * このレコードで計上した API 呼び出しの指紋(src/counted-calls.ts)。親ターン分と
   * サブエージェント分の両方を含む。取り込み側はこれを除外条件にして、カーソルが壊れても
   * 同じ呼び出しを二度計上しない。欠損 = この仕組みより前のレコード(ts による識別へフォールバック)。
   */
  countedCalls?: string[];
  /** countedCalls から決まるレコードの一意キー。呼び出しを計上していないレコードには付かない。 */
  ingestKey?: string;
  unknownModels?: string[];
  subagents?: {              // サブエージェント枠(旧レコード後方互換のため optional)
    costUSD: number;                     // サブエージェント合計(丸めない)
    costByModel: Record<string, number>; // モデルID → USD
    tokens: TokenBuckets;                // 全エージェント合算
    apiCalls: number;                    // 重複排除後メッセージ数
    agentFiles: number;                  // 今回集計対象になったファイル数
  };
}

export interface SlackConfig { webhookUrl: string; promptChars: number; sendFullPrompt: boolean; }

export interface Config {
  notify: { os: boolean; slack: SlackConfig | null };
  minNotifyUSD: number;                    // 既定 0
  costLabel: 'api_equivalent' | 'actual';  // 既定 'api_equivalent'
  fx: { fallbackRate: number; cacheHours: number }; // 既定 160 / 12
  includeDailyTotal: boolean;              // 既定 true
  monthlyBudgetUSD: number;                // 月の予算(USD)。0 で無効(既定 0)。ダッシュボードで当月の使用率を表示する
  dashboard: {
    autoRegenerate: boolean;  // track 実行のたびに report.html を再生成する(既定 true)
    autoReloadSec: number;    // 生成 HTML の自動リロード間隔秒。0 で無効(既定 30)
    days: number;             // 自動再生成時の対象期間(既定 30)
  };
}

export const DEFAULT_CONFIG: Config = {
  notify: { os: true, slack: null },
  minNotifyUSD: 0,
  costLabel: 'api_equivalent',
  fx: { fallbackRate: 160, cacheHours: 12 },
  includeDailyTotal: true,
  monthlyBudgetUSD: 0,
  dashboard: { autoRegenerate: true, autoReloadSec: 30, days: 30 },
};

export interface StopHookInput {
  session_id?: string;
  transcript_path?: string;
  cwd?: string;
  hook_event_name?: string;
  [k: string]: unknown;      // 未知フィールドは無視(将来互換)
}
