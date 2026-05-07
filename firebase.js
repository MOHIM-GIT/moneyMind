// ================================================
// firebase.js — Firebase Configuration
// ================================================
// 🔥 SETUP INSTRUCTIONS:
// 1. Go to https://console.firebase.google.com
// 2. Create a new project
// 3. Go to Project Settings > Your apps > Add Web App
// 4. Copy your config values below
// 5. Enable Authentication (Email/Password) in Firebase Console
// 6. Enable Firestore Database in Firebase Console
// ================================================

const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

// Initialize Firebase
firebase.initializeApp(firebaseConfig);

// Export references
const auth = firebase.auth();
const db   = firebase.firestore();
