# Selection Launcher

Selection Launcher is a Chrome extension that sends selected text to configurable destinations and opens the result in a new tab.

## Build and load

With Node.js 20 or newer, run:

```sh
npm ci
npm run build
```

In Chrome, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the generated `dist/` directory. Run `npm test` to build the extension and run the automated tests.

You can also load the extension from a GitHub Release.

1. Download `selection-launcher-vX.Y.Z.zip` from the release assets.
2. Extract the ZIP into a folder and locate `manifest.json` at the root of the extracted files.
3. In Chrome, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the folder containing `manifest.json`.

## Configure and use

1. Right-click a web page and choose **Selection Launcher — 設定を開く** to open the Japanese settings screen.
2. Choose **送信先を追加**. Enter a name and an absolute HTTP or HTTPS URL in **URL Template**, then choose plain text or Markdown and save. Include at least one placeholder in the path, query, or fragment. You can use either placeholder more than once.
   - Use `{text}` to insert the selection as-is. With `https://example.com/{text}`, selecting `a/b` opens `https://example.com/a/b`. URL punctuation in the selection can change the structure of the URL.
   - Use `{textEncoded}` to keep the selection together as a single value. With `https://example.com/foobar?q={textEncoded}`, selecting `a/b` opens `https://example.com/foobar?q=a%2Fb`.
3. Select text on a page, right-click, and choose a destination under **Selection Launcher**. The extension opens the destination in a new tab. Markdown uses plain text when Chrome cannot provide the original selection structure.

Plain-text sends use the text Chrome supplies to the context menu. Chrome may trim leading and trailing whitespace or replace line breaks and tabs with spaces.

The selected content is included in the destination URL and may remain in browser or destination history.
