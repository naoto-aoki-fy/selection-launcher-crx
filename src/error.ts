const errors = {
  length: '送信先の URL が Chrome の長さ制限を超えました。選択範囲を短くして再試行してください。',
  url: 'Chrome が送信先の URL を受け付けませんでした。設定で URL を確認するか、選択範囲を短くして再試行してください。',
  tab: 'Chrome が新しいタブの作成を拒否しました。Chrome のウィンドウで元のページを開き直して再試行してください。',
  settings: '設定を読み込めませんでした。設定画面で送信先を確認してください。',
};
const reason = new URLSearchParams(location.search).get('reason');
document.querySelector('#reason')!.textContent =
  reason && Object.hasOwn(errors, reason) ? errors[reason as keyof typeof errors] : errors.tab;
