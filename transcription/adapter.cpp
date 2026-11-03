#include "whisper.h"
#include <cstdint>
#include <string>

namespace {
whisper_context *ctx = nullptr;
std::string result;
std::string error;
void json_string(std::string &out, const char *s) {
    out += '"';
    for (const unsigned char *p = reinterpret_cast<const unsigned char *>(s); *p; ++p) {
        const unsigned char c = *p;
        if (c == '"' || c == '\\') { out += '\\'; out += char(c); }
        else if (c < 0x20) { static const char hex[] = "0123456789abcdef"; out += "\\u00"; out += hex[c >> 4]; out += hex[c & 15]; }
        else out += char(c);
    }
    out += '"';
}
}
extern "C" {
int asr_init(void *model, int size) {
    error.clear(); result.clear();
    if (ctx || !model || size <= 0) { error = "invalid model or already initialized"; return -1; }
    auto p = whisper_context_default_params(); p.use_gpu = false;
    ctx = whisper_init_from_buffer_with_params(model, size, p);
    if (!ctx) { error = "model initialization failed"; return -2; }
    return 0;
}
int asr_transcribe(const float *samples, int count) {
    error.clear(); result.clear();
    if (!ctx || !samples || count <= 0 || count > 160000) { error = "invalid state or audio length"; return -1; }
    auto p = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    p.n_threads = 1; p.language = "en"; p.translate = false; p.no_context = true;
    p.print_realtime = false; p.print_progress = false; p.print_timestamps = false; p.print_special = false;
    int rc = whisper_full(ctx, p, samples, count);
    if (rc != 0) { error = "whisper inference failed: " + std::to_string(rc); return -2; }
    result = "{\"segments\":[";
    for (int i = 0, n = whisper_full_n_segments(ctx); i < n; ++i) {
        if (i) result += ',';
        result += "{\"startMs\":" + std::to_string(10 * whisper_full_get_segment_t0(ctx, i));
        result += ",\"endMs\":" + std::to_string(10 * whisper_full_get_segment_t1(ctx, i));
        result += ",\"text\":"; json_string(result, whisper_full_get_segment_text(ctx, i)); result += '}';
    }
    result += "]}"; return 0;
}
const char *asr_result() { return result.c_str(); }
const char *asr_error() { return error.c_str(); }
void asr_destroy() { if (ctx) whisper_free(ctx); ctx = nullptr; result.clear(); error.clear(); }
}
