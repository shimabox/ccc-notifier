# Codex CLI 対応 / Codex CLI Support

[← README に戻る](../README.md)

ccc-notifier は Claude Code だけでなく **OpenAI Codex CLI**(`codex` コマンド)のコストも、同じ通知・履歴・ダッシュボードの仕組みで扱えます。Codex 側のセットアップも `init` に統合されており、追加のツールやアカウント登録は不要です。

## 導入 / Setup

`init` を対話で実行すると、既存の質問(通知チャネル・コスト表示ラベル・為替レート・月予算)の後に、Codex CLI(`~/.codex` ディレクトリ)を検出した場合だけ次の確認が追加されます(既定 Yes)。

```
Codex CLI を検出しました。Codex にもコスト通知を入れますか?
```

CI・スクリプトなど非対話で実行する場合はフラグで指定します。

```bash
npx ccc-notifier init --yes --codex     # Codex に4つの連携hookを導入する
npx ccc-notifier init --yes --no-codex  # Codex には触らない(検出しても何もしない)
```

すでに ccc-notifier の `config.json` がある環境では、アップデート後に素の `init --yes --codex` を一度実行すると、ccc-notifier所有のCodex hookだけを現在の形式へ更新します。Slack・OS通知、予算、単価表示、為替、Claude settings、履歴などは変更せず、テスト通知も送りません。その後Codexを完全に再起動し、`/hooks` で Stop / UserPromptSubmit / SubagentStart / SubagentStop の4つが有効・信頼済みであることを確認してください。UserPromptSubmitは新規hookなので、以前の3hookが信頼済みでも追加レビューが必要です。

初回セットアップ（`config.json` 不在）は従来どおりconfig、Claude hook、Codex hook、テスト通知を含む全体セットアップです。また、既存環境でも対話 `init` や `--budget`、`--slack-only` などの設定フラグを付けた非対話initは通常initになります。全体設定を変更したい場合に使えますが、configの再書き込み、Claude settingsのマージ、有効な通知先へのテスト通知が行われる点に注意してください。

- `--codex` は `~/.codex` が未検出でも強制的に導入します(このとき `~/.codex` ディレクトリと `hooks.json` を新規作成します)。
- `--codex` と `--no-codex` は同時に指定できません。
- `--yes` だけ(`--codex` / `--no-codex` のどちらも未指定)を渡した場合、Codex 側には一切触れません(非対話実行で意図しないファイルを書き換えないための方針です)。
- Codex 連携は通知チャネルの選択(`--no-notify` を含む)とは独立しています。通知なしモードで導入した場合でも `--codex` を付ければ Codex 分の記録・ダッシュボードは有効にできます。

登録先は Claude Code の `~/.claude/settings.json` とは別ファイルの **`~/.codex/hooks.json`** です。既存の `PermissionRequest` などの他イベント・他エントリは一切変更せず、書き込み前には `hooks.json.bak-<タイムスタンプ>` としてバックアップを作成します(新規作成時はバックアップ不要)。`hooks.json` が壊れていて自動編集できない場合は、Claude 側と同じ方針で自動編集を諦め、手動で追記すべき JSON を画面に表示するだけに留めます。

アンインストールする場合は通常どおり `ccc-notifier uninstall` を実行してください。Claude 側の Stop hook に加えて、Codex の `hooks.json` に登録された本ツールのエントリも(導入していれば)あわせて削除します。`--purge` で `~/.ccc-notifier` の記録・設定・キャッシュを削除する点も共通です。

`ccc-notifier doctor` はuserとproject candidateの `hooks.json` / `config.toml` を確認します。JSONでは本ツールのhandler、path、timeout、重複を検査しますが、`config.toml` のinline hookは独自解析せず候補の存在だけを表示します。project trust、hook review、個別disabled、plugin・managed・session sourceを含む実効状態は静的診断だけでは確定できないため、最終状態はCodex内の `/hooks` で確認してください。

検査可能な標準user/project JSON sourceでccc-notifier所有のStop hookを確認できた場合、doctorは最新mtimeの**単一rollout**を先頭から読み、`Codex 最新rollout合計`を表示します。最新ファイルが親rolloutか子rolloutかは分類しないため、どちらか一方だけの値になる場合があります。これは常にAPI従量料金への参考換算で、Claude Code行とは別集計です。複数rollout、親/子rollout、Codexサブエージェント料金を合算せず、historyやcursorも更新しません。TOML、opaque、supplemental env-extraしか確認できない場合は、設定済みと推測して金額を表示しません。

## 重要: hook の信頼承認 / Trusting the hook

**Codex に hook を登録しただけでは通知は動きません。** Codex CLI には hook ごとの信頼確認の仕組みがあり、未承認の hook はサイレントに実行されません(エラーも出ずに黙ってスキップされます)。

`init` で Codex 連携を導入すると、完了メッセージに次の案内が表示されます。

```
次回 codex 起動時に『Hooks need review』が表示されます。『Trust all and continue』を選ぶと有効になります(承認までは動きません)
```

実際の手順:

1. `init` 実行後、次に `codex` を起動する
2. 「**Hooks need review**」(1個以上の hook が新規/変更された旨)が表示される
3. 「**Trust all and continue**」を選ぶ(または「Review hooks」で内容を確認してから個別に承認する)
4. 以降のセッションから Stop hook が発火し、通知・記録が始まる

「Continue without trusting (hooks won't run)」を選んだ場合は hook が動かないままになるので注意してください。この承認状態は Codex 側の `~/.codex/config.toml` に保存されます。ccc-notifier はこのファイルを一切読み書きしません(信頼の可否を確認する手段が無いため、`doctor` は「登録はされているが承認済みかは確認できない」という注意書きに留まります)。

## 仕組み / How it works

Codex CLI にも Claude Code と同様の **Stop hook**(1ターンの応答完了で発火)があり、ccc-notifier はそこに `track --codex` を登録します。

1. Codex がターンを完了すると Stop hook が発火し、`session_id` / `transcript_path`(rollout ファイルのパス)/ `model` などを stdin で渡す
2. `track --codex` が `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` を読み、前回からの**累積トークンカウンタの差分**を集計してそのターンの usage を復元する(Claude の transcript と違い、Codex の rollout は「セッション累積カウンタ」しか記録しないため)
3. 単価表(内蔵 + LiteLLM 自動更新)× トークン数で USD を算出し、為替レートで JPY に換算する
4. Claude Code と**同じ** `~/.ccc-notifier/history.jsonl` に、目印として `source: "codex"` を付けて追記する

記録先が共有されているため、通知本文の「今日: $X」や[月予算](monthly-budget.md)の使用率は常に **Claude Code + Codex の合算**で計算されます(財布は1つです)。通知のフォーマット自体も Claude Code と同じで、モデル名が `GPT-5.5` のように表示されることで区別できます。

## ダッシュボード / Dashboard

Codex 由来のレコードが1件でもあると、`dashboard` に次の要素が追加されます([ダッシュボード](dashboard.md)の共通機能はすべてそのまま使えます)。

- コスト推移グラフの粒度トグルの隣に **[全体] [Claude] [Codex]** のソースフィルタチップが表示され、チャート・モデル別/プロジェクト別内訳・ターン履歴・KPI をソースで絞り込めます
- ターン履歴の該当行に **Codex** バッジが付きます
- Codexでサブエージェントの利用を検出したターンには、**「利用あり(料金はこのターンに含めない)」**と開始・終了数が表示されます。これは親ターン上の利用検出表示で、子の料金は親ターンの金額に一切含まれません。集計対象の child rollout(fork 由来でないもの)のトークン・料金は**「メイン $0 + サブエージェント枠」の独立レコード**として別途履歴に入り、総額へはそちらで加算されます(fork 由来の child と未回収の過去分は、この表示があっても履歴にはまだ入っていません)
- **月予算カードだけはソースフィルタの影響を受けず、常に全ソース合算**です(カード内に「全ソース合算 / all sources」と小さく明記されます)

Codex のレコードが無い環境ではソースフィルタ自体が表示されず、既存の見た目は変わりません。

## Codex Desktop(統合ChatGPTアプリのCodexモード)

Codex Desktopは`~/.codex/sessions`にCLIと同じ形式でrolloutを書きますが、CLIと違ってCodex CLI本体のStop hookが確実に発火するとは限らず、取りこぼしが起きることがあります。ccc-notifierはrolloutの先頭行(`session_meta.originator`)から利用元を判別し、`track`実行時の便乗り取込(hook非依存の増分取り込み)や手動`ccc-notifier scan`でこの取りこぼしを回収します。詳しくは[仕組み](how-it-works.md)の「hook非依存の増分取り込み」を参照してください。

### 注記: 金額が0になるレコード

Codex Desktopの一部ビルドは、rolloutの`token_count`イベントに**トークンの内訳(input/cached/output)を書かず、合計(`total_tokens`)だけ**を残します。さらにこれらのrolloutには`turn_context`(モデル名)も含まれません。ccc-notifierは合計を拾ってターン・時刻・トークン数を履歴に記録しますが、**モデルが不明で単価を引けないため金額は0**になります(内訳もモデルも無い数値に価格を付けると推測になるため、あえて0のままにしています)。

実測(筆者環境、白紙から`scan`した場合)では、Codex Desktopの51レコード中34レコードがこれに該当し、**セッション数は4→38に増えましたが合計額は$7.95のまま変わりませんでした**。「Codex Desktopも取り込める」= 金額も増える、とは限らない点に注意してください。

回収したレコードには正規化した`surface`(例: `codex-tui` / `codex_cli_rs` / `codex_exec` → `cli`、`Codex Desktop` / `codex_desktop` / `codex_work_desktop` → `desktop`、`codex_vscode` → `vscode`、`Claude Code` → `claude-code`、`codex-chrome-extension-sidepanel` → `chrome-extension`、未知値 → `other`)に加え、生の`originator`値も保持します。`doctor`はCodexのoriginator内訳(実機での分布の目安: `codex-tui`が最多、次いで`Codex Desktop`)と、rolloutの追跡漏れ件数を表示します。

## 履歴の再生成 / Rebuilding history (sweep)

`sweep`は既存のコスト履歴と取り込み位置をresetし、Claude Code / Codexの手元に残る元JSONLから概算を再生成します。Codex対応後は`~/.codex/sessions`配下も自動的に走査対象になり、Codexサブエージェントのchild rolloutも**「メイン $0 + サブエージェント枠」の独立レコード**として履歴へ入ります(`~/.codex`が無い/未使用の環境では黙ってスキップされます)。

```bash
npx ccc-notifier sweep                  # Claude/Codexの全期間を再生成
npx ccc-notifier sweep --days 7         # reset後、直近7日だけを再生成
npx ccc-notifier sweep --dry-run        # 全期間の結果をsource先頭からpreview
npx ccc-notifier sweep --dry-run --days 7
```

Codex 分の取り込みがあると、サマリーに次の行が追加されます(Claude 側の「うちサブエージェント」行と同じ書式・同じ字下げです)。

```
  Codex: 3 ターン $0.018(¥3)
```

sweepは通常rolloutを`task_complete`イベントの境界でターンに分割して復元するため、hook導入前のセッションもターン単位で再生成できます。進行中ターンのusageは直前の完了ターンへ混ぜず、そのターン自身のモデルとプロンプトへ分けます。通常実行は毎回履歴とcursorをresetするため、同じsourceから行が倍増しません。`--dry-run`は既存cursorを使わずsource先頭から読みますが、履歴・cursor・dashboard・設定を変更しません。

USDは過去時点の単価を保存・再現せず、sweep実行時に取得した単価表で計算する概算です。JPYも実行時の為替レートを使うため、以前の表示額や当時の条件と一致する保証はありません。

sweepはClaude/Codexを終了・再起動せず実行できます。進行中sourceもbest-effortで読みますが、同時truncate/rewriteは保証せず、読み取り後の末尾は後続hookが回収します。sweep中に完了したturnは通知が欠ける場合があり、通知の再送はありません。完了後は自動的に通常動作へ戻ります。

backupは作りません。元JSONLの消失・移動・破損行は復元できず、途中失敗時は部分履歴/cursorが残り得ます。その場合は同じ`sweep`を再実行してください。dashboardの日次更新stateはresetしますが、config・予算・通知・mute・単価表/為替cache・**Codexサブエージェント利用記録**は保持します。ただし、再生成した過去turnとCodexサブエージェント利用記録の表示用joinは失われる場合があります。サブエージェント分(child rollout)は独立レコードとして再生成されます。詳細は[sweep](sweep.md)を参照してください。

## 金額の意味 / What the cost means

計算方法や「概算値である」という位置づけは Claude Code と同じです。詳しくは [金額の意味](cost.md) を参照してください。ChatGPT Plus / Pro のような**定額プラン**を使っている場合、表示される金額は実際の請求額ではなく「もし従量課金 API で同じやり取りをしたらいくらか」という**参考換算値**です(通知先頭の「API換算」ラベル)。

単価は Anthropic 系と同じ仕組み(内蔵表 + [LiteLLM](https://github.com/BerriAI/litellm) のキャッシュ)で管理されます。通常の`init`、`doctor`、`sweep`がキャッシュを更新し、Stop hookはネットワーク取得を行いません。内蔵表には次のモデルの単価が入っています。

- `gpt-6.3-astra` / `gpt-6.2-astra` / `gpt-6.2-sol` / `gpt-6-astra` / `gpt-6.1-sol` / `gpt-6.1-terra` / `gpt-6-sol` / `gpt-6-luna` / `gpt-5.6-sol` / `gpt-5.6-terra` / `gpt-5.6-luna` / `gpt-5.5` / `gpt-5.4` / `gpt-5.1` / `gpt-5` / `gpt-5.3-codex` / `gpt-5-codex` / `gpt-5.1-codex` / `o3`

これ以外の新しいモデルは、LiteLLM側に完全に一致するモデルIDのレートがある場合だけ計算します。似た名前の古いモデル単価は使わず、取得できない未知モデルは通知・`doctor`に unknown model として表示します。

## 制限 / Limitations

- **サブエージェント/collab スレッド(child rollout)の usage・料金は「メイン $0 + サブエージェント枠」の独立レコードとして集計します**。親のどのターンに属すかの対応付けは推測になるため行いません(親ターン上は4hookによる利用検出の表示のみ)。サブエージェント分は履歴・`report`・ダッシュボードの総額と月予算に含まれますが、この独立レコードからターン単位のOS/Slack通知は送りません
- **fork 由来の child rollout(session_meta に `forked_from_id` を持つもの)は集計対象外です**。fork は親スレッドの履歴と累積トークンカウンタを引き継ぐため、そのまま集計すると親の使用量を丸ごと二重計上します。fork 後の増分だけを切り出す基準点は rollout 内から機械的に判定できないため、安全側(計上しない)に倒しています
- **過去のサブエージェント分の回収**: 健全な既存カーソルが残っている通常のアップグレードでは自動回収されません。`reset-cursors`、`sweep`、またはカーソル消失・破損後の再走査で過去分が取り込まれます。**その際は過去のサブエージェント利用がまとめて入るため、履歴総額・月予算の消化が大きく増えることがあります**
- 実際のpayloadではchildの`turn_id`と親rootの`turn_id`が異なるため、UserPromptSubmitでroot開始境界を匿名記録し、SubagentStartを親session内のactive rootへ割り当てます。SubagentStopはStartで割当済みのagentだけを更新し、未割当Stopは別turnへの誤帰属を避けるため省略します。prompt本文、session/turn/agent ID、cwd、pathは保存しません。これら3hookは利用記録だけを更新し、履歴追記・料金計算・通知・ダッシュボード再生成は行いません
- 4hookの一部が未信頼・無効・失敗した場合や、親Stop後に初めて届いた未知agentなど関連先が曖昧な場合は、別turnへの誤表示を避けるため利用表示を省略します。active中に割当済みの既知agentのlate Stopだけは元turnへ反映されます。次の通常ターンによる再生成、または手動`report` / `dashboard`で表示が更新されます
- 旧v1利用記録は完全一致する既存Historyだけを引き続き表示します。すでに親/child ID不一致で結び付かなかった記録は、時刻から別turnへ推測移行しません。料金・History行数・月予算・通知額はmigrationで変わりません
- **reasoning トークンは output トークンに含まれて課金されます**。これは ccc-notifier 側の仕様ではなく OpenAI の課金仕様そのもので、Codex の `token_count` イベントが運ぶ `output_tokens` にはもともと `reasoning_output_tokens` が含まれています
- **クラウド実行(Web / GitHub / Slack / クラウド委任)は取り込めません。** 実行がクラウド側で行われ、`~/.codex/sessions`にrolloutが残らないためです(2026-08-12時点)。ccc-notifier側に機能を足せば済む話ではなく、**集計の材料が手元に無い**状態です。ChatGPTの通常チャットも同じ理由で対象外です。全体の対応表は[仕組み](how-it-works.md#計測できるものできないもの--what-is-and-isnt-measured)を参照してください

## トラブルシュート / Troubleshooting

**Codex の通知が来ない**場合は次を確認してください。

1. `codex` 側で hook を承認したか(上記「hook の信頼承認」参照。**承認するまで通知は一切動きません**)
2. `npx ccc-notifier doctor` を実行し、「Codex」のブロックを確認する。hook が未登録なら `init --codex` を再実行、登録済みでも承認していない可能性がある旨の注意が出ます

`error.log` に `key integrity mismatch; manual recovery required` がある場合は、利用記録内の匿名識別子を守るため自動修復されません。正しい元のkeyを復元して既存の匿名識別子を維持するか、利用記録とkeyを一組として退避して新しい匿名識別子で初期化するかを明示的に選んでください。通常hook処理はkeyや利用記録を勝手に上書きしません。

`error.log` に `activity lock timeout` が繰り返し記録される場合、同じ端末内でPIDが再利用され、古いlockのPIDが無関係な稼働中processを指している可能性があります。誤って稼働中のwriterを壊さないため、この状態は時間が経っても自動回収しません。まず該当PIDがccc-notifier/Codexの処理でないことを確認し、そのうえで `~/.ccc-notifier/codex-subagent-activity.lock` または `codex-subagent-key.lock` を退避してから再実行してください。確認できない場合は削除せず、そのprocessの終了後に再試行してください。

同じ保存先を複数hostから共有している場合、keyと利用記録の一時ファイルはhostnameそのものではなく匿名host tagで所有元を区別します。60秒以上残った一時ファイルでも、自host tagとdead PIDの両方を確認できるものだけを自動回収します。旧形式のhost tag無しファイルや別hostのファイルは安全のため残ることがありますが、通常の記録には使われません。

**データの保存先を変えたい**場合は環境変数 `CCCN_CODEX_HOME` で `~/.codex` の代わりに使うディレクトリを指定できます(`init` / `doctor` / `sweep` / `track --codex` のすべてがこの値を参照します)。
