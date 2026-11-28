plugins {
    kotlin("jvm") version "2.3.20"
    application
}
repositories { mavenCentral() }
dependencies {
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.json:json:20231013")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.9.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.1")
    implementation("org.jsoup:jsoup:1.17.2")
}
// Extensions are compiled with -jvm-default=disable (legacy DefaultImpls); the SDK interface must match.
kotlin { compilerOptions { freeCompilerArgs.add("-jvm-default=disable") } }
application { mainClass.set("com.hikari.runner.HikariRunnerMain") }
