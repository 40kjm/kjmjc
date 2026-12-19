// MinGW 缺失的 MSVC SDK 头文件补齐：只保留 WebView2.h 用到的部分。
#pragma once
#include <windows.h>

typedef struct EventRegistrationToken {
    __int64 value;
} EventRegistrationToken;

inline bool operator==(const EventRegistrationToken &a, const EventRegistrationToken &b) {
    return a.value == b.value;
}
inline bool operator!=(const EventRegistrationToken &a, const EventRegistrationToken &b) {
    return a.value != b.value;
}
