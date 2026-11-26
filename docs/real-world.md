# A feature in a real React app

When you press **start session** in OpenAI's Realtime Console, where does the browser get its token? Follow the Feature traced the checked-in React code to an Express route without starting the app or using an API key. The checkout was pinned to `ab8b8f5852b47ec1b9ef73bf566851d0eeafddbb`. [Upstream snapshot](https://github.com/openai/openai-realtime-console/tree/ab8b8f5852b47ec1b9ef73bf566851d0eeafddbb)

| What you want to know | Where the tour takes you |
| --- | --- |
| Which control starts this? | The button receives `handleStartSession` through its `onClick` prop. Its two visible labels are “start session” and “starting session...”. [SessionControls.jsx, line 18](https://github.com/openai/openai-realtime-console/blob/ab8b8f5852b47ec1b9ef73bf566851d0eeafddbb/client/components/SessionControls.jsx#L18) |
| Who supplies the implementation? | `SessionControls` forwards `startSession` to `SessionStopped`. `App` supplies the implementation to `SessionControls`. [Forwarded prop](https://github.com/openai/openai-realtime-console/blob/ab8b8f5852b47ec1b9ef73bf566851d0eeafddbb/client/components/SessionControls.jsx#L86) · [Parent binding](https://github.com/openai/openai-realtime-console/blob/ab8b8f5852b47ec1b9ef73bf566851d0eeafddbb/client/components/App.jsx#L159) |
| Where is the request? | `startSession` calls `fetch("/token")`. [App.jsx, line 16](https://github.com/openai/openai-realtime-console/blob/ab8b8f5852b47ec1b9ef73bf566851d0eeafddbb/client/components/App.jsx#L16) |
| Which server code would I open? | Express registers a GET handler for `/token`. [server.js, line 53](https://github.com/openai/openai-realtime-console/blob/ab8b8f5852b47ec1b9ef73bf566851d0eeafddbb/server.js#L53) |

The scanner marked three fetch calls outside its supported same-origin patterns. This tour was generated from source only. The external token exchange lies beyond the traced local route.

## Reproduce it

Run the following from a checkout of Follow the Feature with its dependencies installed.

```sh
git clone https://github.com/openai/openai-realtime-console.git ../realtime-console
git -C ../realtime-console checkout ab8b8f5852b47ec1b9ef73bf566851d0eeafddbb
node bin/follow-the-feature.mjs ../realtime-console --pick /token
```
