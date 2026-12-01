#include <fbjni/fbjni.h>
#include <jni.h>

#include "aokihighlightsOnLoad.hpp"

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
  return facebook::jni::initialize(vm, [] { margelo::nitro::aokihighlights::registerAllNatives(); });
}
