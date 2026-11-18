#include "whisper.h"
#include <cstdint>
#include <string>
#include <vector>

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

int transcribe(const float *samples, int count, const char *full_hints, const char *compact_hints) {
    error.clear(); result.clear();
    if (!ctx || !samples || count <= 0 || count > 160000) { error = "invalid state or audio length"; return -1; }
    auto p = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    p.n_threads = 1; p.language = "en"; p.translate = false; p.no_context = true;
    p.print_realtime = false; p.print_progress = false; p.print_timestamps = false; p.print_special = false;

    // whisper_full reserves one position for the previous-context marker. Try
    // both complete vocabularies against the model's real tokenizer budget.
    // Passing an oversized prompt would make Whisper keep only its tail.
    std::vector<whisper_token> tokens;
    if (full_hints && *full_hints) {
        tokens.resize(whisper_n_text_ctx(ctx) / 2 - 1);
        int token_count = whisper_tokenize(ctx, full_hints, tokens.data(), tokens.size());
        if (token_count < 0 && compact_hints && *compact_hints) {
            token_count = whisper_tokenize(ctx, compact_hints, tokens.data(), tokens.size());
        }
        if (token_count > 0) {
            p.prompt_tokens = tokens.data();
            p.prompt_n_tokens = token_count;
            p.carry_initial_prompt = true;
        }
    }

    int rc = whisper_full(ctx, p, samples, count);
    if (rc != 0) { error = "whisper inference failed: " + std::to_string(rc); return -2; }
    result = "{\"segments\":[";
    for (int i = 0, n = whisper_full_n_segments(ctx); i < n; ++i) {
        if (i) result += ',';
        result += "{\"startMs\":" + std::to_string(10 * whisper_full_get_segment_t0(ctx, i));
        result += ",\"endMs\":" + std::to_string(10 * whisper_full_get_segment_t1(ctx, i));
        result += ",\"text\":"; json_string(result, whisper_full_get_segment_text(ctx, i)); result += '}';
    }
    result += ']';
    if (full_hints) result += ",\"hintTokens\":" + std::to_string(p.prompt_n_tokens);
    result += '}';
    return 0;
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
    return transcribe(samples, count, nullptr, nullptr);
}
int asr_transcribe_with_hints(const float *samples, int count, const char *full_hints, const char *compact_hints) {
    return transcribe(samples, count, full_hints, compact_hints);
}
const char *asr_result() { return result.c_str(); }
const char *asr_error() { return error.c_str(); }
void asr_destroy() { if (ctx) whisper_free(ctx); ctx = nullptr; result.clear(); error.clear(); }
}
