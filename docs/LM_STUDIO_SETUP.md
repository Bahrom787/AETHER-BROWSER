# Using a local model through LM Studio

Aether talks to LM Studio through LM Studio's OpenAI-compatible server. The model runs inside
LM Studio; Aether never contains, downloads or ships model files.

## 1. Start the server in LM Studio

1. Open LM Studio and download the model you want, if you have not already.
2. Open the **Developer** tab and turn the server on. The default address is
   `http://127.0.0.1:1234`. From a terminal you can use `lms server start` instead.
3. Load the model. For a large model such as a 30B one, start with a context length of
   4096–8192 tokens; a longer context needs much more memory. From a terminal:
   `lms load` (it lists your models) or `lms load <model> --context-length 8192`.
   GPU offload, the number of layers on the GPU and other load options are set in LM Studio;
   they are not part of the chat API, so Aether does not show them.
4. Optional: turn on just-in-time model loading in the server settings so LM Studio loads the
   chosen model when the first message arrives.

`lms ps` shows which models are loaded, and `lms ls` which are downloaded.

## 2. Connect Aether

1. Open the AI assistant (the toolbar button, or Ctrl+Shift+Space / ⌘⇧Space).
2. Choose **Find LM Studio or Ollama on this computer**. Aether only checks the usual ports on
   this computer (`127.0.0.1:1234`, `:11434` and `:8080`); it does not scan your network.
3. Pick LM Studio and save. Leave the model empty: Aether asks the server for its model list
   and selects the model that is loaded. The list shows the identifiers LM Studio reports, with
   the quantization and whether each model is loaded, when LM Studio's own API provides them.

You can also add the provider in **Settings → AI assistant → Providers** and use
**Check connection** there.

### API token

If your version of LM Studio offers authentication for its server and you turn it on, create a
token in LM Studio and paste it into the provider's token field. Aether stores it encrypted with
the system keychain (Electron `safeStorage`). It is never written to the settings file, logs,
exported themes or `localStorage`.

## 3. What Aether does with the connection

- **Status:** while the assistant is open, Aether checks the server once a minute, and after a
  failure again after 3, 5, 10, 20, 30 and then every 60 seconds, so it reconnects by itself
  when LM Studio comes back. "Connected" is only shown after the server answered.
- **One request at a time:** a second message to the same server waits until the first answer
  ends, so a local model is never asked for two answers at once.
- **Stop:** the stop button closes the request, and LM Studio stops generating.
- **Time limits** (Settings → AI assistant): connect (10 s), first token (300 s, generous
  because loading a large model takes time) and pause in an answer (120 s).
- **Context:** when LM Studio reports the context the model was loaded with, Aether leaves out
  the oldest messages of a long conversation so it fits, and says so under the answer.
- **Reasoning:** models such as Qwen3 write their reasoning between `<think>` tags or in a
  separate field. Aether folds it under "Reasoning" and does not send it back in later turns.
- **Figures:** under each answer Aether shows the time to the first token, the total time and,
  when LM Studio reports token counts, the number of tokens and tokens per second. Nothing is
  estimated or invented; a figure the server does not send is not shown.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| "LM Studio is not answering at 127.0.0.1:1234" | Start the server in the Developer tab or with `lms server start`, and check the port. |
| "LM Studio is running but lists no models" / "No model is loaded" | Load a model, or turn on just-in-time loading. |
| "The model ran out of memory" | Load the model again with a shorter context, fewer GPU layers or a smaller quantization. |
| "The conversation is longer than the context…" | Start a new chat, send less page text, or load the model with a longer context. |
| "The model did not start answering within 300 s" | The model may still be loading. Wait, or raise the first-token limit. |
| "LM Studio refused the request (401)" | The server requires a token: add it to the provider. |

Never expose LM Studio's port directly to the internet. To use your home computer's model from
another place, see [REMOTE_AI_SETUP.md](REMOTE_AI_SETUP.md).
