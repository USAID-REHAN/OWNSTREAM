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

Open the website and choose **Create an account**. Use a Google address: Gmail, or the
student address of Air University. You get an email with a code. Enter it on the website, and you are signed in. If you closed
the page, sign in with your email and password, and a new code is sent.

![The sign in page](images/sign-in.png)

The first page shows the three steps that are left.

![The first steps after signing in](images/first-steps.png)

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
2. If the model is missing, open **AI model** and choose **Download qwen2.5:3b**. This takes about 1.9 GB.

You never have to start Ollama yourself. When the PC switches to AI mode, Ownstream Host starts Ollama if it is not
running yet, and when the PC switches to Play mode, it ends the Ollama that it started, so the game gets that memory.
An Ollama that you started yourself is left alone.

![The host app offers to download the model](images/host-model-missing.png)

## 5. Ask your first question

Type a question on the first page, or open **Chat**. The answer appears word by word.

- **Model** and **Persona** under the list of chats change who answers and how. You can write your own personas.
- The **safety code** at the top is also shown in the host app. When both are the same, nobody sits in between.
- **Copy** under an answer or a question copies it. Pasted into Word or an email, an answer keeps its headings, lists and tables.
  Program code has its own **Copy** and **Download**.
- **Ask for a file** in your question, for example "Write a study plan as a Word file". The file stands under the answer with a
  **Download** button. It works for Word, PDF, text and HTML.
- **Download as** under every answer saves it as one of the four, also when you did not ask for a file. It saves
  exactly the text that you see, while "give me this as a PDF" lets the model write it again. The files are made in your
  browser, so the chat stays private. PDF does not support Urdu and some other scripts yet; use Word for them.
- Read a file before you hand it in. A small model can leave parts out, repeat itself or be wrong.
- Your chats are saved only on your PC. The Ownstream server passes the messages on but cannot read them. When the PC is
  off, you cannot read old chats either.

![AI chat](images/chat.png)

## 6. Give the agent a task

The agent works in one folder of the gaming PC and nowhere else: `D:\OWNSTREAM-LINKWORK`. The host app makes it when it
starts. Put the files there that the agent may use (**Settings**, **Agent folder**, **Open folder**).

Open **Agent** on the website. Write what it should do, and tick what it may use.

- The folder is fixed. It cannot be changed on the website or in the settings, and a PC without drive D cannot use the agent.
- Before it writes a file or runs a script it asks you, and shows the exact text or script. Answer on the website or in
  the host app.
- It can run only the scripts that come with the app. At the moment that is one: `format_notes`, which removes spaces at the end
  of lines. You cannot add your own, and no script runs while the host app was started as administrator.
- It can write only `.md` and `.txt` files, and it cannot delete anything.
- A task is **Done** only when it did what you ticked. With **Write notes** ticked, a task that wrote nothing counts as **Failed**.
- It is a small model. Simple tasks work best, such as a summary of a few short files. Read the text before you approve it.
- Text inside a file can try to give the agent orders. If it wants to write something you did not ask for, press **Reject**.

![The agent asks before it writes a file](images/agent-approval.png)

## 7. Play a game

Games are added on the gaming PC, by the person who sits at it:

1. In Ownstream Host open **Games** and choose **Add a game**.
2. The app lists the games that Steam, Epic Games and GOG have installed. Choose **Add** next to one.
3. A game that is not in the list: drop the game or its shortcut into the window, or click there to choose the file.
   A Steam link, an Epic link or the program of a game with its options can be typed too.

**Only games can be started.** The website cannot open another app, such as a browser or a tool of Windows, and when a game opens
one, it is not shown on the website. (The one exception is the script of the agent, chapter 6, and it asks you first.) A program counts
as a game only when it is in a folder of games: what Steam, Epic Games and GOG installed, folders called **Games**, and the
folders you add in **Settings**, **Game folders**. A whole drive or a folder such as `Program Files` cannot be added. Programs that
you opened yourself on the PC are left alone, and nothing is closed.

A game can be added only once: the app and the server refuse the same file or link, and the same game of the search,
a second time. To take a game off the list, use the **X** in the corner of its cover in **Games**, and confirm.

The app looks up the name, the cover and the details by itself. If it found the wrong game, choose the right one.

![Adding a game in the host app](images/host-add-game.png)

Then play from anywhere:

1. On the website open **Games**. The games stand on a shelf. Use **Previous** and **Next**, the arrow keys or the mouse.
2. Choose **Play**. The PC switches to Play mode, which closes the AI chat and frees the graphics memory.
3. If you turned on asking first, somebody at the PC has to accept the session.

![The games on the website](images/games.png)

![Starting a game](images/start-game.png)

![The host app asks before a session starts](images/host-question.png)

**Only the game is shown.** Ownstream is not a remote desktop: a session always starts one game, and there is no way
to see or use the rest of the PC. The website shows the window of the game, plays only its sound, and sends the keyboard
and mouse only while the game is in front on the PC. Until the game has opened, the player says that it is starting.
When the game is closed, the session ends. Keep your password to yourself all the same: whoever is signed in can start your games, and
a game may open a browser of its own.

![The player, here with the test picture that stands in for a game](images/player.png)

In the player:

| You want to | Do this |
|---|---|
| Play | Click the picture. The keyboard and mouse then belong to the game, and the controls go away |
| Get your mouse back | Press Ctrl, Alt and Shift together. Outside of full screen, Esc works too |
| Full screen | The button at the bottom right, or F |
| A wider picture | The button next to it, or T |
| Sound | The button at the bottom left, or M |
| Change the quality, or see the frame rate | The button with the two sliders |
| Use a controller | Connect it to the computer with the browser, click the picture and press a button on it. See below |

**With a controller** the left stick walks (W, A, S, D), the right stick moves the mouse, and the triggers are the mouse
buttons (RT left, LT right). A is Space, B is Ctrl, X is R, Y is E, LB is Q, RB is F, View is Tab, Menu is Esc, and the
D-pad is the arrow keys. The game sees a keyboard and a mouse, not a controller.

**The session ends** when you choose **End session**, when the game is closed, and one minute after you closed the page.
A short break of the internet does not end it. The **Sessions** page shows why each session ended.

**The game closes with its session**, from Ownstream Host 1.3.0 on, so save your progress first. The PC asks the game to close, as a click
on its X does. A game that is still open after 15 seconds, for example because it asks "Do you want to quit?", is closed by force, and
then everything you did not save is lost. The same happens when the PC switches to AI mode or you pause sharing. A game that was already
open before the session stays open, and so does the game when somebody quits Ownstream Host on the PC. A game that runs as administrator
cannot be closed by the app: the activity list of the app says so.

**While you play** the screen of the gaming PC changes to 1920 x 1080 and the game fills it, because a 4K picture is too
much for a smooth stream. Your own size comes back when the session ends. In the settings of the game, choose 1920 x 1080
and **Borderless** or **Windowed**: a game in "exclusive" full screen cannot be captured.

**Close other big programs on the PC first.** Windows closes a game when the memory runs out. The player and the host app
warn you when there is little left.

Every session is listed on the **Sessions** page, where you can also make quality profiles.

![Quality profiles and session history](images/stream-history.png)

## 8. Switch between AI and Play

When the PC is busy for a while, the first page and the host app say so and name the reason, for example the processor.

A graphics card cannot do both well at the same time, so the PC is always in one of two modes. Change it on the
first page or in the host app. The whole app changes its colour with it. If a session is open, you are asked first.

![The first page](images/dashboard.png)

## 9. Alerts and access rules

On **Rules** you can:

- link Telegram. You get a code, which you send to the bot as `/start CODE`. Then turn on the alerts you want. `/status`
  tells you whether the PC is online, `/stop` ends a session after you confirm it;
- allow sessions only at certain hours or only from networks you know;
- ask at the PC before every session;
- end a session when nobody uses it.

![Alerts and access rules](images/rules.png)

**Account history**, at the top of this page, lists what happened in your account: pairing, sessions, changed rules, and what
was approved or refused. Nobody can change this list. Look there if you think that somebody else used your account.

## 10. On a phone

Every page also fits a phone.

![The first page, chat and games on a phone](images/phone.png)

## 11. Settings

The website and the host app each have their own settings.

| Where | What you can set |
|---|---|
| Website, for this browser | Colours and the 3D picture. Model and persona of new chats, and whether Enter sends. Stream quality and sound. Notifications when the agent needs you |
| Website, for your account | Name, password, sign out here or everywhere, delete the account |
| Host app, for this PC | Colours and the 3D picture. Start with Windows, the mode after the start, what closing the window does. Ask before every session, end an unused session, keep the PC awake, notifications. Fit the screen while playing. Folders for games, programs that may start. Name of the PC, saved data, unpair |

Three colour themes are available: Ice and ember, Emerald and gold, Violet and rose. The first colour is for AI mode, the
second one for Play mode. On a slow computer set **3D picture** to **Off**.

![Settings of the website](images/settings.png)

![Settings of the host app](images/host-settings.png)

### Lock the PC while you are away

With **Lock this PC** in the host app nobody at the PC can open anything, while the website goes on with chats, agent tasks and games.

1. Choose **Lock this PC**. The first time, enter the password of the account the PC is paired with. The PC needs the internet for this.
2. The padlock closes and the lock covers every screen.
3. To unlock, enter the same password. While somebody plays, press any key first: the game then gets no input
   from the website until nobody has touched the PC for 10 seconds.

This also works without the internet. If you forgot the password, choose a new one on the website, or remove the PC on the Devices page:
that opens the lock too, but it also deletes the chats saved on the PC.

Good to know:

- Ctrl+Alt+Del and a restart cannot be blocked, so keep a password for Windows as well. When somebody opens the Task Manager, or ends
  the app, Windows locks itself. After a restart the PC is locked again as soon as Ownstream Host starts.
- Closing the lid of a laptop normally puts it to sleep, and then the website cannot reach it.
- Nobody can answer a question at a locked PC. A session that has to be allowed there is refused, and so is a program that was
  never started before. Agent tasks can still be approved on the website.
- A game controller plugged into the PC still reaches the game.
- Do not use the lock of Windows (Win+L) while you play. It stops the picture. The AI goes on.

## 12. Stop sharing, or leave

| You want to | Do this |
|---|---|
| Stop all access for now | **Pause sharing** in the host app. It ends sessions and chats at once |
| Remove one PC | **Unpair** on the Devices page or in the host app. The host app then deletes its chats and logs |
| Delete everything | **Settings**, **Delete my account**. Your data is deleted from our databases, and the PC deletes its chats |

## 13. For the admin

The admin of the server has one more page, **Admin**. It lists every account with its name, email address, last sign-in, and the
number of PCs, games and sessions, and it marks an account whose profile is missing. The admin cannot see chats, tasks or the
names of games, and cannot change an account there.

## When something does not work

| What you see | What to do |
|---|---|
| The PC is offline | Is it switched on, and is Ownstream Host running? Look for its icon next to the clock |
| The server cannot be reached | The free server sleeps when nobody uses it. Wait about a minute and try again |
| The code is not accepted | A code works once, for five minutes. Type the one that the app shows now |
| Ollama is not running | Switch the PC to AI mode again; the host app starts Ollama by itself. If its log says that Ollama could not be started, start Ollama on the PC once by hand to see its error |
| The first answer is slow | The model is being loaded. The next answers are faster |
| The player does not connect | Some networks block direct connections. Try another network |
| A session is refused | The message names the rule. Change it on **Rules** |
| The session ended: "almost no memory left" | Windows ran out of memory and closed the game. Close other programs on the PC and play again |
| "The folder of this game was not found" | Steam or Epic Games has not installed the game on this PC, or on a drive that is not connected |
| The game does not react | It runs as administrator, or another window is in front of it on the PC. Start the game without administrator rights |
| A game cannot start | It has no program yet. Open the game in Ownstream Host and choose one |
| The host app has no **Add a game** | It is an old version. Install the newest one from the website |
