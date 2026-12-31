// A made-up app with typical gaps: an outdated Android request and nothing on iOS.
export const SAMPLE = [
  { path: 'app/build.gradle.kts', text: 'plugins { id("com.android.application") }\ndependencies {\n  implementation("com.google.android.play:age-signals:0.0.3")\n}\n' },
  { path: 'app/src/main/java/com/example/notes/MainActivity.kt', text: 'package com.example.notes\n\nclass MainActivity : ComponentActivity() {\n  fun readAge() {\n    val manager = AgeSignalsManagerFactory.create(applicationContext)\n    manager.checkAgeSignals(AgeSignalsRequest.builder().build())\n      .addOnSuccessListener { result -> applyBand(result.userStatus()) }\n  }\n}\n' },
  { path: 'ios/Notes.xcodeproj/project.pbxproj', text: 'IPHONEOS_DEPLOYMENT_TARGET = 17.0;' },
  { path: 'ios/Notes/NotesApp.swift', text: 'import SwiftUI\n\n@main\nstruct NotesApp: App {\n  var body: some Scene { WindowGroup { ContentView() } }\n}\n' },
];
