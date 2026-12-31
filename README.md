# Bandcheck

Does your app ask for the age signal?

From 1 January 2027, California expects apps to request an age signal when they are downloaded and launched. A Texas law is already in effect, and more places follow in 2027. Bandcheck reads an iOS or Android project and tells you whether it makes that request, what is out of date, and where in the code to look.

## Use it

**In a terminal or CI** (Node 20 or newer):

```bash
npx github:5-Vighnesh-0/bandcheck path/to/your/app
```

| Exit code | Meaning |
|---|---|
| 0 | Every platform found asks for the signal, with nothing that needs a fix |
| 1 | A request is missing or needs a fix |
| 2 | No app was found, or the folder could not be read |

**In a browser:** open [bandcheck-roan.vercel.app](https://bandcheck-roan.vercel.app), choose your app folder, write down what each age band sees, and download a dated record. Files are read in the tab and never uploaded. As a second safeguard, the site's security policy blocks fetch, XHR and WebSocket requests.

**Need to add the request?** The [guide](https://bandcheck-roan.vercel.app/guide.html) has the Kotlin and Swift code.

## What it checks

- **Android:** Google Play Age Signals is installed, called, recent enough (0.0.6), asks for access, and handles users who still have to verify their age.
- **iOS:** Declared Age Range is called, the entitlement is on, and people who decline are handled.
- **Cross-platform:** ten Flutter, Expo, React Native, Capacitor and Cordova libraries that wrap those two APIs. For these it cannot see which Google library version is inside, so it asks you to check.
- **Both:** age code that shares a file with analytics or ads code, because Google does not allow the signal to be used for either.

## What it cannot do

- It reads code without running it. Test on a real device that an answer comes back.
- It looks for known names, so a request made through a private wrapper can be missed.
- In a folder with several apps, one that asks can hide one that does not. Scan each app folder separately.
- It does not recognise Unity, Unreal, .NET MAUI, XcodeGen or Kotlin Multiplatform iOS projects.
- It does not decide which laws apply to you, and it is not legal advice.

## Sources

Law dates live in [`site/laws.js`](site/laws.js), each with the page it was checked against. California's official site refused automated access, so that entry relies on a published summary of AB 1856 and links to the official text for you to confirm. Platform rules come from the [Google Play Age Signals](https://developer.android.com/google/play/age-signals/overview) and [Apple Declared Age Range](https://developer.apple.com/documentation/declaredagerange) docs.

Found a wrong date or a wrong result? Open an issue with the smallest example you can share.

## Work on it

There is no build step and there are no dependencies. The site is the `site/` folder, and `site/engine.js` is shared by the site and the command line.

```bash
node --test
```

To charge for the record, set `CHECKOUT_URL` in [`site/config.js`](site/config.js).

MIT licence. The Anybody and Instrument Sans fonts are under the SIL Open Font License ([Anybody](site/font/anybody-LICENSE.txt), [Instrument Sans](site/font/instrument-sans-LICENSE.txt)).
