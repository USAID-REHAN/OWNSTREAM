# User guide

Ownstream lets you use your gaming PC from any browser: chat with an AI model that runs on your own graphics card,
give it small file tasks, and start your games.

The pictures come from the automatic system test. It uses a stand-in for the AI model, so the answers and the speed in
them are examples.

## What you need

- A Windows 10 or 11 PC with a graphics card. This is the PC that does the work.
- Any other device with a modern browser (Chrome, Edge, Firefox or Safari). A phone works too.
- About 2 GB of free space on the PC for the AI model.

## 1. Create an account

Open the website and choose **Create an account**. You get an email with a link that confirms your address. After that,
sign in.

![The sign in page](images/sign-in.png)

The dashboard shows the three steps that are left.

![The first steps on the dashboard](images/first-steps.png)

## 2. Install Ownstream Host on the gaming PC

1. On the gaming PC, open the website and choose **Download Ownstream Host**.
2. Start the installer. Windows may show "Windows protected your PC", because the app has no paid certificate yet.
   Choose **More info**, then **Run anyway**.
3. The app shows a code with six digits. It works once, for five minutes. After that the app shows a new one.

![The code in the host app](images/host-pairing-code.png)

## 3. Pair the PC

On the website open **Devices**, type the code and choose **Pair PC**. Your PC then shows as online.

Never give the code to anybody else. Whoever types it can reach your PC.

![Typing the code on the website](images/pair-a-pc.png)

## 4. Get the AI model

The AI runs in a free program called Ollama.

1. If the host app says that Ollama is not installed, choose **Get Ollama** and install it.
2. If the model is missing, choose **Download model**. This takes about 1.9 GB.

![The host app offers to download the model](images/host-model-missing.png)

## 5. Ask your first question

Open **AI chat**, type a question and press Enter. The answer appears word by word.

- **Model** and **Persona** on the right change who answers and how. You can write your own personas.
- The **safety code** at the top is also shown in the host app. When both are the same, nobody sits in between.
- Your chats are saved only on your PC. The Ownstream server passes the messages on but cannot read them. When the PC is
  off, you cannot read old chats either.

![AI chat](images/chat.png)

## 6. Give the agent a task

Open **Agent tasks**. Write what it should do, name one folder on the PC, and tick what it may use.

- The agent cannot leave that folder.
- Before it writes a file or runs a script it asks you, and shows the exact text or script. Answer on the website or in
  the host app.
- Scripts have to be on the list in the scripts folder of the host app (**Settings**, **Open scripts folder**).

![The agent asks before it writes a file](images/agent-approval.png)

![The same question in the host app](images/host-agent-question.png)

## 7. Play a game or share the desktop

1. Open **Game library** and add a game. Search for it, or type the title by hand.
2. Say how it starts: a Steam or Epic link, a program file or a command.
3. Choose **Play**. The PC switches to streaming mode, which closes the AI chat and frees the graphics memory.
4. If you start a program or a command for the first time, the host app asks at the PC whether that is allowed.

![Starting a game](images/start-game.png)

During a session, anyone who is signed in to your account can see and control the PC. Keep your password to yourself.

In the player, click the picture to use the keyboard and mouse. Press Esc to get your mouse back; in full screen, hold
Esc. The quality can be changed while you play.

**For a smoother picture** set the screen of the gaming PC to 1920 x 1080 first. Reading a 4K screen is slow. For fast
games, choose a quality profile with **Pro mode**. It uses the free programs Sunshine on the PC and Moonlight on the other
device.

Every session is listed on the **Stream** page.

![Quality profiles and session history](images/stream-history.png)

## 8. Switch between AI and streaming

A graphics card cannot do both well at the same time, so the PC is always in one of two modes. Change it on the dashboard
or in the host app. If a session is open, you are asked first.

![The dashboard](images/dashboard.png)

## 9. Alerts and access rules

On **Alerts and rules** you can:

- link Telegram. You get a code, which you send to the bot as `/start CODE`. Then turn on the alerts you want. `/status`
  tells you whether the PC is online, `/stop` ends a session after you confirm it;
- allow sessions only at certain hours or only from networks you know;
- ask at the PC before every session;
- end a session when nobody uses it.

![Alerts and access rules](images/rules.png)

## 10. On a phone

Every page also fits a phone.

![Dashboard, chat and agent tasks on a phone](images/phone.png)

## 11. Stop sharing, or leave

| You want to | Do this |
|---|---|
| Stop all access for now | **Pause sharing** in the host app. It ends sessions and chats at once |
| Remove one PC | **Unpair** on the Devices page or in the host app. The host app then deletes its chats and logs |
| Delete everything | **Settings**, **Delete my account**. Your data is deleted from our databases, and the PC deletes its chats |

![Settings](images/settings.png)

## When something does not work

| What you see | What to do |
|---|---|
| The PC is offline | Is it switched on, and is Ownstream Host running? Look for its icon next to the clock |
| The server cannot be reached | The free server sleeps when nobody uses it. Wait about a minute and try again |
| The code is not accepted | A code works once, for five minutes. Type the one that the app shows now |
| Ollama is not running | Start Ollama on the PC. The host app shows when it is ready |
| The first answer is slow | The model is being loaded. The next answers are faster |
| The player does not connect | Some networks block direct connections. Try another network |
| A session is refused | The message names the rule. Change it on **Alerts and rules** |
