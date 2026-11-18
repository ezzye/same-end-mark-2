cmake_minimum_required(VERSION 3.16)
project(same_end_asr LANGUAGES C CXX)
set(WHISPER_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
add_subdirectory("${WHISPER_SOURCE}" whisper-build)
add_executable(same-end-asr adapter.cpp)
target_link_libraries(same-end-asr PRIVATE whisper)
target_compile_options(same-end-asr PRIVATE -msimd128)
target_link_options(same-end-asr PRIVATE
  -msimd128 -sMODULARIZE=1 -sEXPORT_NAME=createSameEndAsr
  -sENVIRONMENT=worker,node -sALLOW_MEMORY_GROWTH=1
  -sINITIAL_MEMORY=268435456 -sMAXIMUM_MEMORY=805306368
  -sSTACK_SIZE=5242880 -sFILESYSTEM=0 -sMALLOC=emmalloc
  "-sEXPORTED_FUNCTIONS=['_malloc','_free','_asr_init','_asr_transcribe','_asr_transcribe_with_hints','_asr_result','_asr_error','_asr_destroy']"
  "-sEXPORTED_RUNTIME_METHODS=['UTF8ToString','HEAPU8','HEAPF32']")
