# Lasting pages on Mac and Windows

The owner captured a six-second moving picture with sound, shared a photo and closed Chrome without playing the video. After a full keeper process restart, a fresh Chrome profile opened the exact post link and fetched the media from the keeper. The owner then returned and removed the photo. Both the keeper and the fresh viewer observed its removal.

| Keeper | Returning visitor | Playback after keeper restart |
| --- | --- | --- |
| Mounted Mac arm64 DMG, Electron 45.4.1 | Chrome 156 | Photo and video matched their content hashes. The visitor decoded 37 frames and 11,284 audio bytes. |
| Installed Windows x64 app on MSI, Electron 45.4.1 | Chrome 157 | Photo and video matched their content hashes. The visitor decoded 39 frames and 12,104 audio bytes. |
| Portable Windows x64 app on the same MSI | Chrome 157 | A second run decoded 39 frames and 11,442 audio bytes. The temporary extracted directory was removed and verified absent. |

The private checks used generated media and a local coordinator. They measured browser audio decoding. A listener, a machine power cycle and an overnight match were outside these runs.

On the physical MSI the first cross-built installer installed its app but shipped an uninstaller with an invalid NSIS CRC. The intended Windows-generated uninstaller matched the embedded CRC and removed that test installation through its ordinary uninstall entry point. The install directory, registration and shortcuts were gone, and the Windows startup configuration matched the baseline. The packaging check now examines the inner uninstaller as well as the outer installer and requires Windows for the supported Windows build.

In a separate two-profile Chrome test, the ordinary Home tab-sharing action created a lasting room. The same audio and video tracks, exact link, 46-character draft and fresh two-way chat survived a 25-second test grant renewal. A removed message stayed absent. The earlier public web release tested open rooms, requests to an away host, approval on return, and private file-only video sharing on the physical Pixel over Wi-Fi.
