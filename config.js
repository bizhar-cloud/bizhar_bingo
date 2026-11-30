/* On static hosting, rooms use the Firebase database from the original game.
   The included Node server serves this file with provider set to "server". */
window.BingoConfig = {
  provider: 'firebase',
  databaseURL: 'https://bizharbingo-default-rtdb.firebaseio.com',
  agoraAppId: '3a993f3595994020b47f876125a14471',
  voiceTokenEndpoint: ''
};
