# Selection Launcher

Selection Launcher is a Chrome extension that sends selected text to configurable destinations and opens the result in a new tab.

## Build and load

With Node.js 20 or newer, run:

```sh
npm ci
npm run build
```

In Chrome, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the generated `dist/` directory. Run `npm test` to build the extension and run the automated tests.

## Configure and use

1. Right-click a web page and choose **Selection Launcher — 設定を開く** to open the Japanese settings screen.
2. Choose **送信先を追加**. Enter a name, an absolute HTTP or HTTPS URL, and the query parameter the destination expects, such as `q`. Choose plain text or Markdown and save.
3. Select text on a page, right-click, and choose a destination under **Selection Launcher**. The extension opens the destination in a new tab. Markdown uses plain text when Chrome cannot provide the original selection structure.

Plain-text sends use the text Chrome supplies to the context menu. Chrome may trim leading and trailing whitespace or replace line breaks and tabs with spaces.

The selected content is included in the destination URL and may remain in browser or destination history.
