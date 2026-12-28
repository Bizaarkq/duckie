# Duckie 🦆

**The power of the CLI, as easy as a conversation.** Duckie is a free, open source duck for the community: talk to Claude Code the way you would talk to a teammate, and make your day a bit friendlier.

A talking rubber duck for Claude Code. It tells you what matters in a long report, answers your doubts on the side without cluttering the task, and lets you build by talking, hands free.

```text
● ON · listening, go ahead
What you say or type goes to: Duckie, on the side

    __      Duckie
  <(o )___  Listening
   ( ._> /
    `---'

Current conversation › What is a JWT? › And who signs it?
```

> **Beta.** Talking needs Linux with Node 18 or later, and has been tried on one machine. The pane is in English. The duck speaks the language Claude does, and takes spoken orders in English and Spanish.
>
> **Experimental.** "Hands free" and the voice filter are new and off by default. The filter has only been measured with synthetic voices. With "Hands free" on, any voice saying the whole phrase can allow a permission unless the filter is on: mind who else is around.

## How it works

```mermaid
flowchart TD
  You(["🎙️ You speak"]) --> Ears["<b>Ears</b><br/>turn your voice into text"]
  Ears --> Route{"What did<br/>you say?"}

  Route -->|"an order<br/>“mute yourself”"| Order["<b>Duckie obeys</b><br/>by itself"]
  Route -->|"a doubt<br/>“what is a JWT?”"| Side["<b>Side talk</b><br/>one small request"]
  Route -->|"work, in together mode<br/>“add a test”"| Task["<b>Current conversation</b><br/>as if you had typed it"]

  Task -->|"long reply"| Points["<b>Key points</b><br/>one small request"]

  Order --> Mouth["<b>Mouth</b><br/>turns text into voice"]
  Side --> Mouth
  Points --> Mouth
  Mouth --> Hear(["🔊 You hear it"])

  classDef free fill:#d3f5dd,stroke:#1a7f37,color:#0b3d1a
  classDef paid fill:#ffe5c2,stroke:#bc6c00,color:#4a2a00
  class Ears,Route,Order,Mouth free
  class Side,Task,Points paid
```

🟩 On your computer, no tokens · 🟧 Claude, uses tokens

A short reply in together mode skips the key points and is read as it is.

**The voice is free; the thinking is not.** The models that turn your voice into text and text into voice run on your computer, so no audio is sent to Claude and talking uses no tokens. Orders such as "mute yourself" or "back to the conversation" are recognized there too.

Tokens are used when Claude has to think: to answer a doubt, to sum up a long reply, or to work on your task. Side talks stay out of the task, so they do not make its context longer. A doubt is sent with a short extract instead of the whole conversation: in one test, 883 tokens instead of about 87,000. See [What it costs](#what-it-costs).

## Install

In Claude Code:

```
/plugin install duckie --marketplace Bizaarkq/duckie
```

Then set up listening and talking, once (about 500 MB to `~/.local/share/duckie`, more with a bigger voice):

```
/duckie setup
```

Without the setup the duck still sums up and answers in writing, and reads aloud with the system's robotic voice where `spd-say` is present.

## Commands

| Command | What it does |
| --- | --- |
| `/duckie` | Opens the microphone for a side talk the task does not see |
| `/duckie <question>` | The same, and asks in writing |
| `/duckie together` | What you say goes to the task: build by talking |
| `/duckie task` | Ends the talk and returns to the normal chat |
| `/duckie summary` | Tells the last reply again; add `brief`, `medium`, `points` or `full` for another level just this once |
| `/duckie go` | Lists your other chats; `/duckie go billing` goes to the one about billing |
| `/duckie voice` | Shows your voice and how to change it |
| `/duckie mute` | Turns the voice off or on |
| `/duckie learn` | Learns your voice, for the [voice filter](#only-your-voice) |
| `/duckie forget` | Deletes what it learned of your voice |
| `/duckie stop` | Stops talking and listening, and keeps the side talk |

It greets you when the microphone is open: talk from then on. There is nothing to press: it answers when you pause. Talk over it to interrupt it.

It says goodbye when you press "Stop" or say "bye", and has an answer for "shut up" too. These phrases follow Claude's output style (`/config`): the first time you talk, one request to the model writes a few in that manner, and they are kept for later. To choose the words yourself, set "Phrases" to `custom` in `/config` and write them in the four fields below it.

The first line of the pane always says whether it hears you: `○ OFF`, `◌ OPENING` or `● ON`, and where your words go. While it is on, the same line stays under the prompt.

The options are a list, the main one always first. Click one, or type `d` and its letter as the whole message: `dt` to talk, `ds` to stop, `do` for the other chats, then `d1` for the first of them. The codes work while the pane is open, and only those of options on screen: anything else goes where it always goes. Inside the pane (ctrl+x tab) the letter alone is enough.

### While you work together

```text
          __      Duckie
█▇▅▆ ))) <(O )___  I hear you…
         ( ._> /
          `---'

\_▪▪▪________/ Not sent yet · 20 words
```

The bars follow your voice while the microphone is open, in any talk: they move when you speak and lie flat when you stop. The nest fills with what you have said, and empties when it is sent.

Take your time: pauses do not cut what you say. The pane shows your words as they come, under "Not sent yet", and they go to Claude as one message after 4 seconds of silence ("Pause before it sends" in `/config`), or at once when you say "send it". "Forget it" throws them away. If you close the microphone first, they wait in the prompt, not sent.

Need to think? Say "wait for me", "hold on" or "let me think" ("esperame", "dame un segundo", "dejame pensar"), alone or at the end of what you say. The pause becomes three times longer until those words go, 12 seconds by default. The pane counts down the seconds left; say it again to start the count over, or say nothing and they are sent. While there are words not sent yet, a plain "stop" does the same; with none, it closes the microphone as always. In a side talk, the duck holds its answer in the same way. The short forms work in Portuguese, French, Italian and German too.

Your words are written while you speak, so you see at once what the duck understood. The last ones may still change until you pause. If one is wrong, say so before it is sent:

| Say | In Spanish | What it does |
| --- | --- | --- |
| "Correct *login* to *logout*", "I didn't say *login*, I said *logout*" | "Corregí *login* por *logout*", "No dije *login*, dije *logout*" | Replaces what sounds the most like it |
| "*Duki* is spelled D, U, C, K, I, E" | "*Duki* se escribe D, U, C, K, I, E" | The same, letter by letter. Letters are often misheard |
| "Delete the last sentence" | "Borrá lo último" | Takes out the last sentence |

What fixes a word can be misheard too. Two options never are: "Fix it by hand" (`df`) moves your words to the prompt for you to edit, and "Remove the last sentence" (`dl`) takes it out.

Then the pane tells you where they are:

| It says | It means |
| --- | --- |
| `Not sent yet` | You can go on, send it or discard it |
| `◌ Waiting for Claude to read it` | Sent. Claude is in the middle of a step and reads it after |
| `✓ Claude has it` | It is in the conversation |
| `Claude is working · 2:13 · Bash: Run the tests` | How long Claude has been at it, and on what |

## Things to say

| Say | In Spanish | What happens |
| --- | --- | --- |
| "let's work together" | "trabajemos juntos" | Your words go to the task from now on |
| "I have a question" | "tengo una duda" | Opens a side talk |
| "take it to the conversation", "tell Claude what we talked about", "let's do it" | "llevalo a la conversación", "metelo a la conversación", "pasá la conversación", "pasale a Claude lo que hablamos", "hagámoslo" | Sends the whole side talk to the task and works on it. It may be part of a longer sentence. The option "Hand over to the conversation" leaves it in the box for you to edit and send |
| "by the way, what is a mock?", "side question: …" | "por cierto, ¿qué es un mock?", "una pregunta aparte: …" | While working together: the duck answers that one thing aside, and your next words go to the task as before |
| "back to the conversation" | "volvamos a la conversación" | Leaves the side talk: back to working together if you were, otherwise closes the microphone |
| "send it", "forget it" | "mandalo", "olvidalo" | While working together: sends what you have said, or throws it away |
| "wait for me", "let me think" | "esperame", "dejame pensar" | Gives you three times the pause before your words go |
| "sum it up", "give me more details", "give me the points", "tell me everything" | "resumilo", "dame más detalle", "dame los puntos", "contame todo" | Tells the last reply again, at that level. In a side talk these are questions like any other |
| "stop the task", "cancel that" | "pará la tarea", "cancelá eso" | Cancels what the task is doing |
| "close the microphone" | "cerrá el micrófono" | Stops talking and listening |
| "mute yourself", "turn on your voice" | "silenciate", "activá la voz" | Goes on in writing, still listening; or aloud again |
| "let's go to Duckie billing", "take me to the billing chat" | "vamos con Duckie facturas", "llevame al chat de facturas" | Goes to that chat |
| "show me my chats" | "mostrame los chats" | Lists your other chats |
| "learn my voice" | "registrá mi voz" | [Learns your voice](#only-your-voice) and turns the filter on |
| "forget my voice" | "olvidá mi voz" | Deletes what it learned |
| "turn off the voice filter", "turn on the voice filter" | "desactivá el filtro de voz", "activá el filtro de voz" | Hears everyone, or only you again |

Both work whatever your language is. Single words often transcribe wrong: prefer the phrases. In a side talk you can also type them.

## One turn at a time

By default the microphone stays open for a continuous talk. With other people around, turn on "Press to talk" in `/config`: then:

- **Hold the space bar** with the prompt empty, talk, and let go: the microphone closes and your words go at once. Hold it about half a second before you talk, until the pane shows it is listening. Pauses while you hold it cut nothing. A quick tap, or a space amid words, is still a space.
- **Or choose "Talk"** (or type `dt`) and say what you need: the microphone closes by itself once your words go, after the usual pause.

Either way the talk goes on where it was the next time. The space bar relies on your keyboard repeating a held key, which is how systems come by default. It is also the key of Claude Code's own dictation, `/voice`: use one or the other.
 "Hands free" takes precedence over it.

## Without touching the keyboard

Turn on "Hands free" in `/config` once, and from then on your voice is enough:

- **The microphone comes back by itself.** It opens with the session and, instead of closing after 3 minutes or when you say "bye", it rests: `◐ RESTING`. Say "hello Duckie" ("hola Duckie") to go on. You can ask in the same breath: "hello Duckie, what is a mock?". The "Close the microphone" option does close it.
- **Permissions are answered aloud.** The duck tells you which tool Claude wants to use and on what. Say "yes, allow it" ("sí, permitilo") or "no". A "yes" alone does not allow anything, since it may be meant for someone else. It allows that one time only.
- **So are Claude's questions.** Say the number, the name of the option, or "my answer is" ("mi respuesta es") and your own words.

"Repeat that" ("repetilo") tells it again. The dialog stays on screen all the while, so the keyboard works too. With "Hands free" off, the duck only tells you that Claude waits for you on screen.

While it rests, Duckie transcribes the start of what it hears to know if you called it, on your computer. The rest is dropped: it is not shown, kept or sent. Your system shows the microphone in use all that time. With several sessions open, one of them has it.

Starting the terminal and Claude Code by voice is up to your operating system.

## Only your voice

With the voice filter, Duckie obeys you and ignores other people, music and games. It is off until you ask for it: say "learn my voice" ("registrá mi voz"), or turn on "Voice filter" in `/config`.

The duck asks for six short phrases, two in your everyday voice, two loud and two soft, and asks again for one it could not use. Say "cancel" ("cancelar") to stop. What you say meanwhile goes nowhere. The first time, it downloads a 27 MB model.

From then on, another voice is not transcribed for anyone: nothing is sent or shown, it does not cut the duck off and does not wake it. The pane says "ignored, not your voice".

- **Allowing a permission takes a close match.** When it is not sure it is you, it asks you to say it again. A plain "no" or "stop" is taken from a voice that is only a little like yours. The same close match is needed to change whose voice counts: learning again, forgetting, or turning the filter off.
- **Very short phrases are weak evidence.** A single word often says too little about who spoke. Prefer whole sentences: "yes, sure, I allow it" passes more easily than a word.
- **It does not judge whether a voice is human.** An electrolarynx or a synthetic voice is learned like any other.

### If it stops recognizing you

A cold, another microphone or an illness changes a voice. When you have been ignored a few times in a row, say "it's me, Duckie, let me in" ("soy yo, Duckie, dejame pasar"). Every voice is then heard, until Duckie restarts or you say "turn on the voice filter".

Anyone can say that phrase, so it opens no more than this: a permission is still allowed only by a voice that matches yours, and only that voice can teach it a new one or turn the filter off. The price: if your voice changed for good, you can still talk, work and say no, but to allow by voice again you need the keyboard once (`/duckie forget`, then say "learn my voice").

### What it keeps

One file, `~/.local/share/duckie/voiceprint.json`, readable only by you: six lists of numbers that describe how your voice sounds, and which model made them. No audio and no words.

### What it is not

It is not a lock. A recording or a clone of your voice can pass, and so can a voice much like yours, above all in a short phrase. Two people using the same model of electrolarynx sound more alike than two natural voices. Loud speakers that mix the duck's voice or a game with yours make it harder to recognize you.

## What it is up to

```text
    __                __                __                __
 )<(O )___         Q<(o )___         T<(o )___         ?<(o )___/
   ( ._> /           ( ._> /           ( ._> /           ( ._> |
    `---'             `---'             `---'             `---'
  hears you         looks into it     works (helmet on) needs you on screen
```

It opens its beak and flaps while it talks, puts on a top hat to tell you a summary, wags its tail when a permission or a question waits for you, and dozes off when muted. "Animate the duck" in `/config` keeps it still.

## How much it tells

After a long reply the duck tells you about it. "How much it tells" in `/config` sets the level:

| Level | What you hear | Tokens |
| --- | --- | --- |
| `brief` | A few sentences, as a teammate would tell you: what changed, what is missing, and the question if one waits for you | One small request |
| `medium` | The same, with the why and what it means for you | One small request, with a longer answer |
| `points` | A numbered list of key points, up to 7 | One small request |
| `full` | The whole reply, word for word. Code is only announced, since it is on screen | None |

"Key points" limits how many the list may have. A long reply read in full can take minutes: talk over the duck or press Stop to cut it.

## Choose a voice

With none chosen, the setup downloads the lightest voice for your language, or none if you already have one that speaks it. The language is the one Claude answers in (`language` in its settings) unless you set "Voice language". With no language set in either, it speaks English. The duck's own short phrases exist in English and Spanish; other languages hear the English ones, except for the greetings and farewells, which are written in yours.

```
/duckie voice es                    list the Spanish ones
/duckie voice supertonic-f4         download it and use it
```

Or write its name under "Voice" in `/config` and run `/duckie setup`. The last one you choose counts.

| Voices | Languages | Samples |
| --- | --- | --- |
| `supertonic-f1` to `f5`, `supertonic-m1` to `m5` | 31, one download for all | [Supertonic 3](https://huggingface.co/spaces/Supertone/supertonic-3) |
| `kokoro-dora`, `kokoro-alex` | Spanish | [Kokoro](https://huggingface.co/spaces/hexgrad/Kokoro-TTS) |
| More than 180 Piper voices, such as `es_MX-claude-high` | Over 40 | [Piper](https://rhasspy.github.io/piper-samples/) |

Piper answers soonest. Supertonic and Kokoro say English technical words more clearly.

## Several sessions

```mermaid
flowchart TD
  You(["🧑 You"])

  You <-->|"talk with one at a time"| B

  subgraph Flock["The flock: one duck per chat, each knows only its own"]
    direction LR
    A["🦆 <b>shop</b><br/>finished, waits to speak"]
    B["🦆 <b>billing</b><br/>has the microphone"]
    C["🦆 <b>blog</b><br/>needs your permission"]
  end

  A --> Mouth
  B --> Mouth
  C --> Mouth
  B --> Mic

  Mouth["🔊 <b>One voice</b><br/>they speak in turns"]
  Mic["🎙️ <b>One microphone</b><br/>opening it in a chat closes it in the other"]

  classDef duck fill:#fff3bf,stroke:#b08800,color:#3d2f00
  classDef live fill:#d3f5dd,stroke:#1a7f37,color:#0b3d1a
  classDef turn fill:#dbeafe,stroke:#1d5fbf,color:#0b2a5b
  class A,C duck
  class B live
  class Mouth,Mic turn
```

And this is how you move from one to another:

```mermaid
sequenceDiagram
  actor You
  participant B as 🦆 billing
  participant C as 🦆 blog
  C-->>B: "blog" needs you
  You->>B: let's go to Duckie blog
  B->>C: hands over the microphone
  Note over C: its chat opens in a new tab
  C->>You: Here I am, in blog.
```


Each session has its own duck, and they take turns: one speaks at a time, and only one microphone is open. Opening it in one session closes it in the other. The rest say which duck has it and whether it is hearing you: `○ OFF HERE · Duckie in shop has the microphone (hearing you now)`. A duck says who it is, "This is Duckie, from my-project", when another one spoke last. Talking over any of them hushes it.

When another chat waits for you, the pane shows a button such as `"Billing report" needs you` within ten seconds, and pressing it goes there. The ✕ beside it hides the call in every session until that chat stops waiting and waits again.

To move between them, press "Other chats" in the pane, or say "let's go to Duckie billing". The order must say Duckie, duck or chat, and any words of the chat's title or folder. The duck there greets you and takes over the microphone if it was open, and the chat opens in a new terminal tab (Ptyxis, GNOME Terminal, or your default terminal). Only background chats, those in `claude agents`, can be opened that way: one in a terminal of its own greets you there, and you switch to it yourself.

## Settings

In `/config`, search for "duckie": name, key points (1 to 7; try 7), how much it tells, reading aloud, voice speed, the pause before it answers, the longer one before it sends, the quietest voice it takes for yours, and the voice filter.

If noises interrupt the duck, or it misses you, compare the level the pane shows for each sound with "Quietest voice (dB)" and set it between your voice and the noise.

## What it costs

Listening, transcribing and speaking happen on your machine and use no tokens. These do, on top of the task's own work:

- Each automatic summary, after a reply of 400 characters or more while the pane is open: one small request with that reply only. At the `full` level, none.
- Each thing you say or ask in a side talk: one small request with the last reply, its key points and the side talk.
- Its greetings and farewells: one request the first time you talk, and again only if you change Claude's output style or language. None with your own phrases.

When that is not enough to answer, as with "what did we decide at the start?", the duck asks again with the whole conversation. That second request comes from the prompt cache when it is warm, takes longer, and costs more the longer the conversation is. To have it always read everything, turn on "Always read the whole conversation" in `/config`.

The duck uses the session's model. To give it another, such as `haiku`, set "Model" in `/config`. Reading the whole conversation always stays with the session's model, whose cache holds it.

Working together costs what typing the same messages would, plus the summaries. Close the pane to stop them.

## Privacy and safety

- The microphone opens only when you ask, shows as open in the pane, and closes after 3 minutes without speech, saying so. With "Hands free" on, which is off unless you choose it, it opens with the session and rests instead of closing.
- Audio is never stored and never leaves your machine. The transcribed text goes to Claude, and that includes other people talking nearby.
- With "Hands free" on, a permission can be allowed by any voice the microphone hears saying the whole phrase, unless the [voice filter](#only-your-voice) is on, and even then a recording of yours can pass. Mind that with others around.
- While working together, the task acts on what it hears under your session's permission mode. Avoid bypass mode for anything delicate.
- Side talks have no tools: the duck answers from the conversation and reads no files.

## Uninstall

Remove the plugin with `/plugin`, and the folder `~/.local/share/duckie`, which also holds what it learned of your voice.

## Develop

```
claude --plugin-dir .
claude plugin validate .
claude plugin test .
node --test bin/*.test.mjs
```

## How it was made

Duckie was built in one long conversation in Claude Code. [Bizaarkq](https://github.com/Bizaarkq) brought the idea, decided how it should behave and tried it along the way; Claude Opus 5.6 wrote the code, the tests and this page.

## Credits

[Piper](https://github.com/OHF-Voice/piper1-gpl) voices, each under its own license · [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) (OpenRAIL-M, which restricts some uses) · [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0) · [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) by NVIDIA (CC BY 4.0) · [Silero VAD](https://github.com/snakers4/silero-vad) (MIT) · [WeSpeaker ResNet34-LM](https://github.com/wenet-e2e/wespeaker), trained on VoxCeleb (CC BY 4.0), for the voice filter · [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache 2.0), which contains [eSpeak NG](https://github.com/espeak-ng/espeak-ng) (GPL 3.0). They are downloaded at setup, not included here.

Some Piper voices do not allow commercial use, and a few state no clear license. If you use Duckie at work, check the [model card](https://huggingface.co/rhasspy/piper-voices) of your voice.

Duckie itself is [MIT](LICENSE).
