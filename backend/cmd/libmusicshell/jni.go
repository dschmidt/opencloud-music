//go:build android

package main

/*
#include <jni.h>
#include <stdlib.h>

static const char* musicGetString(JNIEnv* env, jstring value) {
	return (*env)->GetStringUTFChars(env, value, NULL);
}

static void musicReleaseString(JNIEnv* env, jstring value, const char* chars) {
	(*env)->ReleaseStringUTFChars(env, value, chars);
}

static jstring musicNewString(JNIEnv* env, const char* chars) {
	return (*env)->NewStringUTF(env, chars);
}
*/
import "C"

import "unsafe"

// Java_io_github_dschmidt_opencloud_1music_media_Shell_start starts the shell for the playback
// service of the Android app, which may run without the page: Android Auto and the media card
// start it by themselves.
//
//export Java_io_github_dschmidt_opencloud_1music_media_Shell_start
func Java_io_github_dschmidt_opencloud_1music_media_Shell_start(env *C.JNIEnv, _ C.jclass, web, music C.jstring, insecure C.jboolean) C.jstring {
	webChars := C.musicGetString(env, web)
	defer C.musicReleaseString(env, web, webChars)
	musicChars := C.musicGetString(env, music)
	defer C.musicReleaseString(env, music, musicChars)
	empty := C.CString("")
	defer C.free(unsafe.Pointer(empty))
	answer := MusicShellStart(webChars, musicChars, empty, empty, C.int(insecure))
	defer C.free(unsafe.Pointer(answer))
	return C.musicNewString(env, answer)
}
