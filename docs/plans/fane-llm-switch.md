# Switching Fane between model providers

Fane can run on Anthropic or on the Mistral API. Moving from one to the other is one command, because only four profiles carry a model.

Personal details (people's names, household facts, calendar names, where earlier notes are kept) are not in this public repository. They are in the owner's private plugins repository, `fane-plugins`, in `docs/FORK-PRIVATE-NOTES.md`.

```
scripts/fane-llm.sh                    # which preset Fane is on
scripts/fane-llm.sh mistral            # what would change
scripts/fane-llm.sh mistral --go       # switch (Fane sleeps and wakes, about 30 seconds)
scripts/fane-llm.sh anthropic --go     # and back
```

Run it from your own terminal, not through Fane. Each `--go` first copies `config.json` to `~/.local/share/cadet/backups/config-before-llm-<preset>-<time>.json`.

## How it works

Every call site, every schedule and every pinned conversation names one of four profiles. A preset says which model sits behind each profile and which connection is the default. A preset can also re-pin a few call sites (`callSites` in the preset); on Mistral the memory call sites go to the existing `deepseek-background` profile. Nothing else in the config is touched: the other call-site pins, schedules, the other profiles and the memory settings stay as they are.

| Profile | Used by | `anthropic` preset | `mistral` preset |
| --- | --- | --- | --- |
| `balanced` | conversations, main agent, anything unpinned | Sonnet 4.6, medium effort, 86k cap | Mistral Large 4, medium effort, 86k cap |
| `sonnet-long` | 7 background agents, the schedules | Sonnet 4.6, 200k, 5-minute cache | Mistral 5 Flash, high effort, 200k |
| `quality-optimized` | advisor, "Quality" in the chat menu | Opus 5.5 | Mistral Large 4, high effort |
| `cost-optimized` | 22 simple call sites (titles, greetings, labels, yes/no decisions) | built-in default (Haiku) | Mistral Small 4, no reasoning |
| `deepseek-background` (call-site pins) | 11 memory call sites: recall, memoryV3SelectL2, memoryRetrospective, memoryRetrieval, memoryRouter, memoryV2Sweep, memoryV2Migration, patternScan, narrativeRefinement, conversationSummarization, preferenceExtraction | pinned to `cost-optimized` (Haiku) | DeepSeek V4.1 Flash, no reasoning |

On Anthropic, `balanced` runs at medium effort since 25 December 2026 (owner: not sure high is needed for everyday conversations; it was high before). `sonnet-long` and `quality-optimized` stay at high. It takes effect the next time the `anthropic` preset is applied.

The presets are in `scripts/fane-llm/presets.json`, as full profile entries. To change a model, edit that file, commit, push, `scripts/fane-deploy.sh HEAD --go` (scripts only: Fane keeps running), then run the switch again with `--go`. The `claude-fable` profile is not part of a preset: it stays on Anthropic and fails while there is no Anthropic credit.

After a switch, check a real tool call with a one-off schedule (about $0.03 on Large 4):

```
cd ~/.local/share/cadet/assistants/Fane-Cadet
assistant schedules create "llm test" -e "0 0 1 1 *" -d "one-off" --profile sonnet-long --no-enabled --json \
  -m "Call todo_list once with view=brief and say how many tasks it returned. Send nothing, change nothing."
assistant schedules execute <id> && assistant schedules runs <id> --json
assistant schedules delete <id> --force
```

## Models on the Mistral connection (read from docs.mistral.ai on 25 December 2026)

One key and one connection (`openai-compatible-personal`, `https://api.mistral.ai/v1`) reach all of these, third-party models included. Prices are US dollars per million tokens, standard tier.

| Model | Id for the `model` field | In / cached / out | Context | Reasoning | Notes |
| --- | --- | --- | --- | --- | --- |
| Mistral Large 4 | `mistral-large-latest` (= `mistral-large-4`) | 0.70 / 0.07 / 2.10 | 1M | always on: low, medium, high; high when left out | The flagship. Tool calls checked through Fane on 25 December |
| Mistral Small 4 | `mistral-small-latest` (= `mistral-small-2603`) | 0.15 / – / 0.60 | 256k | high or none | With none the answer is plain text: right for call sites with a tiny answer budget |
| Mistral 5 Flash (preview) | `mistral-5-flash` | 0.21 / 0.025 / 0.60 | 1M | not documented | Tool calls checked through Fane on 25 December |
| Mistral 5 Nano (preview) | `mistral-5-nano` | 0.105 / 0.0125 / 0.30 | 1M | not documented | Same |
| Ministral 3 8B | `ministral-8b-latest` | 0.15 / – / 0.15 | 256k | not documented | |
| DeepSeek V4.1 Flash (preview, hosted) | `deepseek-v4-1-flash-1017` | 0.30 / 0.007 / 1.20 | 1M | not documented | Very cheap cached input. Tool calls checked on 25 December |
| GLM 5.4 (hosted) | `zai-glm-5-4` | 1.40 / 0.18 / 4.40 | 1M | not documented | Twice the price of Large 4 |
| GLM 5.3 (hosted) | `zai-glm-latest` | 1.40 / 0.14 / 4.40 | 1M | low, high, max | |
| GLM 5.3 Flash (hosted) | `zai-glm-5-3-flash` | 0.15 / 0.03 / 0.50 | 1M | low, high, max; cannot be off | Tool calls checked on 25 December |

Tool test of 25 December 2026 (one schedule run that loads the Tasks skill and reads the board, about 31k tokens of context, run twice per model): Large 4 $0.045 and 11 s, Mistral 5 Flash $0.017 and 13 s, DeepSeek V4.1 Flash $0.015 and 7 s, GLM 5.3 Flash $0.013 and 7 s. All four called the tools correctly. The owner chose to take schedules and background agents off Large 4 that day.

Light call sites, test of 25 December 2026 (13 short tasks with a known right answer, three runs each, two tasks dropped because both models failed them; scripts not kept). Small 4: right on titles, yes/no, a notification decision, greetings and a summary; on memory tasks it missed a memory that mattered every time (a household preference, for a recipe change; which one is in the private notes), wrapped JSON in a code fence when told not to, and once found nothing to remember in a conversation holding two facts. About 19 of 33 strict, 24 if fences are forgiven. DeepSeek V4.1 Flash: 29 of 33; its misses were picking one memory too few or too many. Mistral 5 Nano: empty answers on 15 of 18, as it reasons before answering. Both Small 4 and DeepSeek answer in about half a second. Hence Small 4 for the simple sites and DeepSeek for the memory sites, at twice the input price ($0.30 against $0.15).

Retiring on 30 April 2027: `mistral-large-2512` (Large 3) and `mistral-medium-latest` (Medium 3.5). The older custom profiles `mistral-large` and `mistral-medium` still point at them.

## Reasoning effort per model (Mistral's own documents, 25 December 2026)

The one request field is `reasoning_effort`; a Cadet profile sets it through `effort`, and `thinking` off asks for `none`. Each model accepts its own set of values:

| Model | Accepted values | Off possible | Source |
| --- | --- | --- | --- |
| Mistral Small 4 | none, high | yes | docs.mistral.ai, reasoning page |
| Mistral Large 4 | low, medium, high (high when left out) | no: `none` is an HTTP 400 since 29 October 2026 | reasoning page and release note |
| Mistral 5 Flash, Mistral 5 Nano | low, high, max (high by default) | no | the models' Hugging Face cards; the hosted API pages say nothing |
| GLM 5.3, GLM 5.3 Flash | low, high, max | no | reasoning page |
| DeepSeek V4.1 Flash | not documented | in practice yes: with thinking off it answers directly | measured |

Mistral 5 also recommends temperature 1.0 and top_p 1.0 on those cards. Measured through Fane on 25 December: on Mistral 5 Flash and Nano every effort value, `none` and `medium` included, was accepted and gave about the same 80 to 160 answer tokens on a one-line sum, so the value could not be shown to change anything; a 6-word title cost Nano about 150 tokens whatever the setting, and came back empty with a 60-token budget.

## What to know about Mistral models in Cadet

- Large 4 cannot have reasoning switched off. A profile with thinking disabled sends no effort at all, and Large 4 then reasons at high. The preset therefore enables thinking and sets the effort.
- A model that always reasons spends answer tokens on thinking. On a call site with a very small answer budget (a title is 60 tokens) the answer can come back empty. Keep those sites on Small 4 with effort `none`.
- Reasoning models return the answer as typed blocks. Cadet reads them since 0.14.1 (upstream fix #1130); before that the answer was "[object Object]".
- `cacheTtl` and the fork's Anthropic fixes do nothing on this connection.
- A price line (`llm.pricingOverrides`) is needed per model id for the daily cost report; the preset adds them.
