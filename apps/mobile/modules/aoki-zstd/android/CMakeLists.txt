cmake_minimum_required(VERSION 3.22.1)

project(aokizstd LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(AOKI_ZSTD_ROOT "${CMAKE_SOURCE_DIR}/..")

add_library(
  aokizstd SHARED
  src/main/cpp/cpp-adapter.cpp
  "${AOKI_ZSTD_ROOT}/Vendor/zstd/zstddeclib.c"
)

include(${CMAKE_SOURCE_DIR}/../nitrogen/generated/android/aokizstd+autolinking.cmake)

target_include_directories(
  aokizstd
  PRIVATE "${AOKI_ZSTD_ROOT}/cpp" "${AOKI_ZSTD_ROOT}/Vendor/zstd/include"
)

# Unoptimized, the decoder is several times slower, so Debug builds use -O2 too.
target_compile_options(aokizstd PRIVATE -O2)

target_link_options(
  aokizstd PRIVATE "-Wl,-z,common-page-size=16384" "-Wl,-z,max-page-size=16384"
)
