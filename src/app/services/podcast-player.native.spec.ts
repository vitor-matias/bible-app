import { provideHttpClient } from "@angular/common/http"
import { provideHttpClientTesting } from "@angular/common/http/testing"
import { TestBed } from "@angular/core/testing"
import { NATIVE_AUDIO_PLUGIN } from "../tokens"
import { AnalyticsService } from "./analytics.service"
import type { NativeAudioPlugin } from "./native-audio.types"
import {
  type ChapterEpisode,
  PodcastPlayerService,
} from "./podcast-player.service"

/** The player on the apps' own (NativeAudio): what differs from the web's. */
describe("PodcastPlayerService in the apps", () => {
  let plugin: { [K in keyof NativeAudioPlugin]: ReturnType<typeof vi.fn> }

  beforeEach(() => {
    const done = () => vi.fn().mockResolvedValue(undefined)
    plugin = {
      create: done(),
      load: done(),
      play: done(),
      pause: done(),
      seek: done(),
      setRate: done(),
      setMuted: done(),
      destroy: done(),
      addListener: vi.fn(() =>
        Promise.resolve({ remove: () => Promise.resolve() }),
      ),
    }
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AnalyticsService, useValue: { track: vi.fn() } },
        { provide: NATIVE_AUDIO_PLUGIN, useValue: plugin },
      ],
    })
  })

  // Android: the next part, played muted to unlock it (Safari's rule), took
  // audio focus from the part playing, which paused.
  it("plays only the part heard, not the next one made ready", async () => {
    const part = (day: number, start: number): ChapterEpisode => ({
      day,
      title: "Salmo 119",
      url: `https://x/${day}.m4a`,
      start,
      end: start + 300,
    })
    const first = part(180, 60)
    const player = TestBed.inject(PodcastPlayerService)
    player.toggle(first, [first, part(181, 40)])
    await vi.waitFor(() =>
      expect(plugin.load).toHaveBeenCalledWith(
        expect.objectContaining({ url: "https://x/181.m4a" }),
      ),
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(plugin.play).toHaveBeenCalledOnce()
    expect(plugin.setMuted).not.toHaveBeenCalledWith(
      expect.objectContaining({ muted: true }),
    )
  })
})
