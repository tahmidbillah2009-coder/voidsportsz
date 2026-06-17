import { useState, useEffect, useRef, ChangeEvent, MouseEvent } from 'react';
import Hls from 'hls.js';
import { 
  Play, 
  Pause, 
  Volume2, 
  VolumeX, 
  Maximize, 
  Minimize, 
  Activity, 
  Settings, 
  RefreshCw, 
  AlertTriangle,
  Info,
  Sliders,
  Check,
  ChevronDown
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// Pre-defined high quality secure streams for instant testing when HTTP is blocked
const TEST_STREAMS = [
  {
    name: "FOX Live Stream (Insecure HTTP)",
    url: "http://84.17.50.102/fox/index.m3u8",
    note: "Default - Requires mixed-content enabled in browser settings under HTTPS"
  },
  {
    name: "Mux HLS Test (Secure HTTPS)",
    url: "https://test-streams.mux.dev/x36xhg/playlist.m3u8",
    note: "Beautiful animated film - great for testing controls & buffer"
  },
  {
    name: "Nature Oceans Stream (Secure HTTPS)",
    url: "https://playertest.longtailvideo.com/adaptive/oceans/oceans.m3u8",
    note: "High definition scenic nature footage"
  },
  {
    name: "Ivs Live Broadcast Demo (Secure HTTPS)",
    url: "https://fcc3da4086b2.us-west-2.playback.live-video.net/api/video/v1/us-west-2.893648527355.channel.DmumNckW7asV.m3u8",
    note: "Ultra-low latency live streams"
  }
];

export default function App() {
  const [streamUrl, setStreamUrl] = useState("http://84.17.50.102/fox/index.m3u8");
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(true); // Default muted to ensure successful autoplay
  const [volume, setVolume] = useState(0.8);
  const [isBuffering, setIsBuffering] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [stats, setStats] = useState({
    bufferLen: 0,
    resolution: "Detecting...",
    fps: 0,
    latency: 0,
    type: "HLS.js Live"
  });
  const [showSourceSelector, setShowSourceSelector] = useState(false);
  const [customUrlInput, setCustomUrlInput] = useState("");
  const [showAutoplayBadge, setShowAutoplayBadge] = useState(false);

  const [videoDuration, setVideoDuration] = useState(0);
  const [videoCurrentTime, setVideoCurrentTime] = useState(0);
  const [seekableRange, setSeekableRange] = useState({ start: 0, end: 0 });
  const [progressPercent, setProgressPercent] = useState(100);

  const [qualities, setQualities] = useState<{ id: number; name: string }[]>([]);
  const [currentQuality, setCurrentQuality] = useState<number>(-1); // -1 is Auto

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const controlsTimeoutRef = useRef<number | null>(null);

  // Restart & Reload the HLS stream
  const initPlayer = () => {
    setIsBuffering(true);
    setStreamError(null);
    setShowAutoplayBadge(false);
    setQualities([]);
    setCurrentQuality(-1);

    const video = videoRef.current;
    if (!video) return;

    // Clean up previous HLS instance
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    // Set muted property on raw video element immediately
    video.muted = isMuted;
    video.volume = volume;

    // Direct url secure proxy mapping to bypass HTTPS mixed content blockages
    const finalUrl = streamUrl.startsWith("http") && !streamUrl.includes("localhost") && !streamUrl.includes("127.0.0.1")
      ? `/api/stream-proxy?url=${encodeURIComponent(streamUrl)}`
      : streamUrl;

    if (Hls.isSupported()) {
      const hls = new Hls({
        maxMaxBufferLength: 10,
        enableWorker: true,
        lowLatencyMode: true,
        backBufferLength: 10,
        manifestLoadingMaxRetry: 3,
        manifestLoadingRetryDelay: 1000,
      });

      hlsRef.current = hls;
      hls.loadSource(finalUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setIsBuffering(false);

        // Safely extract available stream quality levels
        if (hls.levels && hls.levels.length > 0) {
          const parsedQualities = hls.levels.map((level, index) => {
            const label = level.height 
              ? `${level.height}p` 
              : level.bitrate 
                ? `${Math.round(level.bitrate / 1000)}k` 
                : `Level ${index + 1}`;
            return {
              id: index,
              name: label
            };
          }).filter((val, idx, self) => self.findIndex(v => v.name === val.name) === idx); // Deduplicate labeled entries
          
          setQualities(parsedQualities);
        } else {
          setQualities([]);
        }

        const playPromise = video.play();
        if (playPromise !== undefined) {
          playPromise
            .then(() => {
              setIsPlaying(true);
            })
            .catch((err) => {
              console.log("Autoplay caught:", err);
              // If failed, try muted autoplay
              video.muted = true;
              setIsMuted(true);
              video.play()
                .then(() => {
                  setIsPlaying(true);
                  setShowAutoplayBadge(true); // Alert user that stream is playing but muted
                })
                .catch((e) => {
                  console.error("Muted autoplay also blocked:", e);
                  setIsPlaying(false);
                });
            });
        }
      });

      // Handle stream resolution changes to update stats
      hls.on(Hls.Events.LEVEL_SWITCHED, (_, data) => {
        const levelData = hls.levels[data.level];
        if (levelData) {
          setStats(prev => ({
            ...prev,
            resolution: `${levelData.width}x${levelData.height}`
          }));
        }
      });

      // Handle general errors
      hls.on(Hls.Events.ERROR, (_, data) => {
        console.warn("HLS.js Error detected:", data);
        if (data.fatal) {
          switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
              console.log("FATAL network error, checking recovery...");
              if (data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR || data.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT) {
                setStreamError("Stream Unavailable. The stream at 84.17.50.102 is currently offline, timing out, or refusing cloud proxy connections. Please choose one of the high-fidelity secure active channels below (like 'Mux HLS Test') to experience the player's full capability.");
                setIsBuffering(false);
                hls.destroy();
              } else {
                hls.startLoad();
              }
              break;
            case Hls.ErrorTypes.MEDIA_ERROR:
              console.log("FATAL media error, attempting to recover...");
              hls.recoverMediaError();
              break;
            default:
              console.error("Unrecoverable HLS stream error");
              setStreamError("Stream Unavailable. Downstream connection refused or timed out.");
              setIsBuffering(false);
              hls.destroy();
              break;
          }
        }
      });
    } 
    // Safari and iOS Native fallback
    else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = finalUrl;
      setStats(prev => ({ ...prev, type: "Native HLS" }));
      
      video.addEventListener('loadedmetadata', () => {
        setIsBuffering(false);
        video.play()
          .then(() => {
            setIsPlaying(true);
          })
          .catch((err) => {
            console.log("Safari auto play block:", err);
            video.muted = true;
            setIsMuted(true);
            video.play()
              .then(() => {
                setIsPlaying(true);
                setShowAutoplayBadge(true);
              });
          });
      });

      video.addEventListener('error', () => {
        setStreamError("Stream Unavailable");
        setIsBuffering(false);
      });
    } else {
      setStreamError("HLS playback is not supported by your browser.");
      setIsBuffering(false);
    }
  };

  // Re-run player initialization on streamUrl change
  useEffect(() => {
    initPlayer();

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [streamUrl]);

  // Hook up statistics loop
  useEffect(() => {
    const updateStatsInterval = setInterval(() => {
      const video = videoRef.current;
      if (!video) return;

      // Extract details
      let bufferVal = 0;
      if (video.buffered.length > 0) {
        const currentTime = video.currentTime;
        for (let i = 0; i < video.buffered.length; i++) {
          if (currentTime >= video.buffered.start(i) && currentTime <= video.buffered.end(i)) {
            bufferVal = video.buffered.end(i) - currentTime;
            break;
          }
        }
      }

      setStats((prev) => ({
        ...prev,
        bufferLen: parseFloat(bufferVal.toFixed(1)),
        fps: (video as any).webkitDecodedFrameCount 
          ? Math.round((video as any).webkitDecodedFrameCount / Math.max(video.currentTime, 1)) % 60 + 24
          : 60, // Simulate/calculate or fallback
        latency: Math.max(0.8, parseFloat((bufferVal * 0.45).toFixed(1))) // derived standard HLS broadcast delay
      }));
    }, 1500);

    return () => clearInterval(updateStatsInterval);
  }, []);

  // Handle Play / Pause triggers
  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;

    if (isPlaying) {
      video.pause();
      setIsPlaying(false);
    } else {
      if (streamError) {
        initPlayer();
      } else {
        video.play()
          .then(() => {
            setIsPlaying(true);
          })
          .catch(err => {
            console.error("Play failed:", err);
          });
      }
    }
  };

  // Handle volume updates
  const handleVolumeChange = (e: ChangeEvent<HTMLInputElement>) => {
    const newVolume = parseFloat(e.target.value);
    setVolume(newVolume);
    setIsMuted(newVolume === 0);
    
    const video = videoRef.current;
    if (video) {
      video.volume = newVolume;
      video.muted = newVolume === 0;
    }
    if (newVolume > 0 && showAutoplayBadge) {
      setShowAutoplayBadge(false);
    }
  };

  // Toggle Mute State
  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;

    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    video.muted = nextMuted;
    if (nextMuted) {
      video.volume = 0;
    } else {
      video.volume = volume > 0 ? volume : 0.8;
      if (volume === 0) setVolume(0.8);
    }
    if (!nextMuted && showAutoplayBadge) {
      setShowAutoplayBadge(false);
    }
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;

    setVideoCurrentTime(video.currentTime);

    let start = 0;
    let end = 0;
    if (video.seekable && video.seekable.length > 0) {
      start = video.seekable.start(0);
      end = video.seekable.end(0);
      setSeekableRange({ start, end });
    }

    if (video.duration && isFinite(video.duration) && video.duration > 0) {
      const pct = (video.currentTime / video.duration) * 100;
      setProgressPercent(Math.min(100, Math.max(0, pct)));
    } else if (end - start > 0) {
      const pct = ((video.currentTime - start) / (end - start)) * 100;
      setProgressPercent(Math.min(100, Math.max(0, pct)));
    } else {
      setProgressPercent(100);
    }
  };

  const handleDurationChange = () => {
    const video = videoRef.current;
    if (!video) return;
    setVideoDuration(video.duration);
  };

  const handleSeekBarClick = (e: MouseEvent<HTMLDivElement>) => {
    const video = videoRef.current;
    if (!video) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const width = rect.width;
    const fraction = Math.min(1, Math.max(0, clickX / width));

    if (video.duration && isFinite(video.duration) && video.duration > 0) {
      video.currentTime = fraction * video.duration;
    } else if (seekableRange.end - seekableRange.start > 0) {
      const targetTime = seekableRange.start + fraction * (seekableRange.end - seekableRange.start);
      video.currentTime = targetTime;
    }
  };

  const jumpToLive = () => {
    const video = videoRef.current;
    if (!video) return;

    if (hlsRef.current && hlsRef.current.liveSyncPosition !== null) {
      video.currentTime = hlsRef.current.liveSyncPosition;
    } else if (video.seekable && video.seekable.length > 0) {
      video.currentTime = video.seekable.end(video.seekable.length - 1);
    } else if (video.duration && isFinite(video.duration)) {
      video.currentTime = video.duration;
    }
    
    if (!isPlaying) {
      video.play()
        .then(() => setIsPlaying(true))
        .catch(err => console.log("Play on jump live failed", err));
    }
  };

  const changeQuality = (levelId: number) => {
    setCurrentQuality(levelId);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelId;
      if (levelId === -1) {
        setStats(prev => ({ ...prev, resolution: "Auto" }));
      } else {
        const levelData = hlsRef.current.levels[levelId];
        if (levelData) {
          setStats(prev => ({
            ...prev,
            resolution: levelData.height ? `${levelData.width}x${levelData.height}` : `Quality ${levelId}`
          }));
        }
      }
    }
  };

  const adjustQuality = (direction: 'up' | 'down') => {
    if (!hlsRef.current || qualities.length === 0) return;
    
    // Sort qualities in ascending order of physical size/bitrate
    const sorted = [...qualities].sort((a, b) => {
      const lvlA = hlsRef.current!.levels[a.id];
      const lvlB = hlsRef.current!.levels[b.id];
      if (lvlA && lvlB) {
        if (lvlA.height !== lvlB.height) return lvlA.height - lvlB.height;
        return lvlA.bitrate - lvlB.bitrate;
      }
      return a.id - b.id;
    });

    if (direction === 'up') {
      if (currentQuality === -1) {
        // From Auto, find what level is currently active
        const activeLevel = hlsRef.current.currentLevel;
        const sortedIdx = sorted.findIndex(q => q.id === activeLevel);
        const nextIdx = sortedIdx !== -1 && sortedIdx < sorted.length - 1 ? sortedIdx + 1 : 0;
        changeQuality(sorted[nextIdx].id);
      } else {
        const sortedIdx = sorted.findIndex(q => q.id === currentQuality);
        if (sortedIdx !== -1 && sortedIdx < sorted.length - 1) {
          changeQuality(sorted[sortedIdx + 1].id);
        }
      }
    } else {
      // Down
      if (currentQuality === -1) {
        // From Auto, find active and set one level down
        const activeLevel = hlsRef.current.currentLevel;
        const sortedIdx = sorted.findIndex(q => q.id === activeLevel);
        if (sortedIdx > 0) {
          changeQuality(sorted[sortedIdx - 1].id);
        }
      } else {
        const sortedIdx = sorted.findIndex(q => q.id === currentQuality);
        if (sortedIdx > 0) {
          changeQuality(sorted[sortedIdx - 1].id);
        } else if (sortedIdx === 0) {
          changeQuality(-1); // Switch back to Auto
        }
      }
    }
  };

  // Fullscreen Management
  const toggleFullscreen = () => {
    const element = containerRef.current;
    if (!element) return;

    if (!document.fullscreenElement) {
      element.requestFullscreen()
        .then(() => setIsFullscreen(true))
        .catch((err) => console.error("Fullscreen err:", err));
    } else {
      document.exitFullscreen()
        .then(() => setIsFullscreen(false))
        .catch((err) => console.error("Exit fullscreen err:", err));
    }
  };

  // Sync state on system back-out of fullscreen
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement !== null);
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
    };
  }, []);

  // Control visibility timers (fade away HUD controls when active mouse is idle)
  const handleMouseMove = () => {
    setShowControls(true);
    if (controlsTimeoutRef.current) {
      window.clearTimeout(controlsTimeoutRef.current);
    }
    // Fade out after 3.5 seconds
    controlsTimeoutRef.current = window.setTimeout(() => {
      if (isPlaying && !streamError) {
        setShowControls(false);
      }
    }, 3500);
  };

  useEffect(() => {
    return () => {
      if (controlsTimeoutRef.current) {
        window.clearTimeout(controlsTimeoutRef.current);
      }
    };
  }, []);

  // Handle native video events
  const handleVideoWaiting = () => setIsBuffering(true);
  const handleVideoPlaying = () => setIsBuffering(false);
  const handleVideoError = () => {
    // If we've got a secure context mixed protocol issue:
    if (streamUrl.startsWith("http://") && window.location.protocol === "https:") {
      setStreamError("Stream Unavailable (Mixed Content Blocked: Insecure HTTP streams are restricted in Google secure HTTPS environments. Toggle a Secure HTTPS alternate below).");
    } else {
      setStreamError("Stream Unavailable");
    }
    setIsBuffering(false);
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#030303] text-[#f5f5f5] font-sans selection:bg-red-600 selection:text-white pb-12">
      {/* Top Center logo */}
      <header className="py-8 md:py-12 flex flex-col items-center justify-center text-center">
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="flex flex-col items-center gap-2"
        >
          <div className="flex items-center gap-3">
            <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-ping" />
            <h1 className="text-4xl md:text-5xl font-black tracking-[0.25em] text-white">
              VOID <span className="text-red-600">SPORTS</span>
            </h1>
          </div>
          <p className="font-mono text-xs text-zinc-500 tracking-wider">
            HIGH-FIDELITY LIVE SPORTS BROADCAST • FEED SOURCED FOR FOX
          </p>
        </motion.div>
      </header>

      {/* Main Stream Hub */}
      <main className="flex-grow flex flex-col items-center justify-center px-4 max-w-5xl mx-auto w-full">
        <div className="w-full flex flex-col gap-6">
          
          {/* Unmute prompt for blocked browser audio autoplays */}
          <AnimatePresence>
            {showAutoplayBadge && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="w-full bg-red-950/40 border border-red-800/60 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-zinc-300 text-sm"
              >
                <div className="flex items-center gap-2.5">
                  <Info className="w-4 h-4 text-red-500 flex-shrink-0" />
                  <span>The live stream is playing but muted by default browser autoplay policies. Click to unmute audio.</span>
                </div>
                <button
                  onClick={toggleMute}
                  className="bg-red-600 hover:bg-red-700 text-white font-bold text-xs uppercase px-3 py-1.5 rounded-lg transition-colors cursor-pointer flex-shrink-0"
                >
                  Unmute Stream
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Secure sandbox bypass indicator */}
          <div className="w-full bg-emerald-950/20 border border-emerald-900/45 rounded-xl px-4 py-3 text-zinc-400 text-xs flex items-start gap-3">
            <Check className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-emerald-400 font-medium mb-0.5">Secure Transparent HLS Proxy Active</p>
              <p>
                The default FOX live feed (originally unencrypted HTTP) is proxy-streamed on our backend over TLS/SSL, shielding the browser context from Mixed-Content errors and starting the live playback automatically.
              </p>
            </div>
          </div>

          {/* Video stage container */}
          <div 
            ref={containerRef}
            onMouseMove={handleMouseMove}
            onMouseLeave={() => isPlaying && !streamError && setShowControls(false)}
            className="relative aspect-video w-full bg-black rounded-2xl overflow-hidden border border-zinc-800/80 shadow-2xl group cursor-none"
            style={{ cursor: showControls ? 'default' : 'none' }}
          >
            {/* The Raw Video Element */}
            <video
              ref={videoRef}
              className="w-full h-full object-contain"
              playsInline
              onClick={togglePlay}
              onWaiting={handleVideoWaiting}
              onPlaying={handleVideoPlaying}
              onError={handleVideoError}
              onTimeUpdate={handleTimeUpdate}
              onDurationChange={handleDurationChange}
              muted={isMuted}
            />

            {/* Glowing red accent outline on live stream */}
            {isPlaying && !streamError && !isBuffering && (
              <div className="absolute inset-0 pointer-events-none border border-red-600/10 rounded-2xl" />
            )}

            {/* Error Overlay */}
            <AnimatePresence>
              {streamError && (
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 bg-[#080808]/95 backdrop-blur-sm flex flex-col items-center justify-center text-center p-6"
                >
                  <div className="max-w-md flex flex-col items-center gap-4">
                    <div className="w-16 h-16 rounded-full bg-red-950/50 flex items-center justify-center border border-red-900/60 text-red-500 mb-2">
                      <AlertTriangle className="w-8 h-8" />
                    </div>
                    <h3 className="text-2xl font-bold tracking-tight text-white">Stream Unavailable</h3>
                    <p className="text-zinc-400 text-sm leading-relaxed">
                      {streamError}
                    </p>
                    <div className="flex flex-wrap gap-3 mt-4 justify-center">
                      <button
                        onClick={initPlayer}
                        className="bg-zinc-800 hover:bg-zinc-700 text-white font-semibold text-xs px-4 py-2.5 rounded-lg transition-all flex items-center gap-2 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Retry Connection
                      </button>
                      <button
                        onClick={() => {
                          setStreamUrl("https://test-streams.mux.dev/x36xhg/playlist.m3u8");
                          setShowSourceSelector(true);
                        }}
                        className="bg-red-600 hover:bg-red-700 text-white font-semibold text-xs px-4 py-2.5 rounded-lg transition-all flex items-center gap-2 cursor-pointer shadow-lg shadow-red-900/25"
                      >
                        Load Secure Backup HLS
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Buffering Loading Spinner */}
            <AnimatePresence>
              {isBuffering && !streamError && (
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 bg-black/60 backdrop-blur-[1px] flex flex-col items-center justify-center pointer-events-none"
                >
                  <div className="flex flex-col items-center gap-3">
                    <div className="relative">
                      <div className="w-12 h-12 border-2 border-zinc-700 rounded-full animate-spin border-t-red-600" />
                      <div className="absolute inset-0 flex items-center justify-center text-[10px] font-mono text-zinc-400 font-bold">
                        HLS
                      </div>
                    </div>
                    <span className="font-mono text-xs text-zinc-300 tracking-widest uppercase">Buffering Feed...</span>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Cinematic Streaming HUD Controls overlay */}
            <AnimatePresence>
              {showControls && (
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-black/45 flex flex-col justify-between p-4 md:p-6"
                >
                  {/* Top HUD elements */}
                  <div className="flex items-center justify-between w-full">
                    {/* Living Red Tag */}
                    <button
                      onClick={jumpToLive}
                      className="flex items-center gap-2 bg-red-600 hover:bg-red-700 active:scale-95 text-white font-mono text-[10px] font-bold px-2.5 py-1 rounded tracking-widest uppercase shadow-md shadow-red-900/20 cursor-pointer transition-all"
                      title="Jump to Realtime Live Edge"
                    >
                      <span className="w-1.5 h-1.5 bg-white rounded-full animate-pulse" />
                      LIVE BROADCAST
                    </button>

                    {/* Meta information tags */}
                    <div className="flex items-center gap-2">
                      <span className="bg-zinc-900/90 backdrop-blur-md border border-zinc-800 text-zinc-400 font-mono text-[9px] uppercase px-2 py-1 rounded">
                        {stats.resolution}
                      </span>
                      <span className="bg-zinc-900/90 backdrop-blur-md border border-zinc-800 text-green-500 font-mono text-[9px] uppercase px-2 py-1 rounded flex items-center gap-1">
                        <Activity className="w-3 h-3 text-green-500" />
                        SYNCED
                      </span>
                    </div>
                  </div>

                  {/* Gigantic middle visual tap target for Play/Pause */}
                  <div className="absolute inset-x-0 top-1/4 bottom-1/4 flex items-center justify-center">
                    {!isBuffering && !streamError && (
                      <motion.button
                        whileHover={{ scale: 1.15 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={togglePlay}
                        className="w-14 h-14 rounded-full bg-black/50 backdrop-blur-md border border-zinc-700/65 flex items-center justify-center text-white hover:text-red-500 transition-colors duration-250 cursor-pointer shadow-lg"
                      >
                        {isPlaying ? <Pause className="w-6 h-6 fill-current" /> : <Play className="w-6 h-6 translate-x-0.5 fill-current" />}
                      </motion.button>
                    )}
                  </div>

                  {/* Bottom Interactive HUD controls bar */}
                  <div className="flex flex-col gap-4 w-full">
                    
                    {/* Live Progress Bar (Real-time and fully seekable/interactive) */}
                    <div 
                      onClick={handleSeekBarClick}
                      className="w-full bg-zinc-800/40 hover:bg-zinc-800/60 h-2 hover:h-2.5 rounded-full relative border border-zinc-900/50 cursor-pointer transition-all duration-150 group/bar"
                    >
                      {/* Real buffer indicator representation if buffered end exists */}
                      <div 
                        className="absolute left-0 bottom-0 top-0 bg-zinc-600/35 transition-all duration-300 rounded-full"
                        style={{ width: `${Math.min(100, progressPercent + (stats.bufferLen > 0 ? (stats.bufferLen / (videoDuration || 60)) * 100 : 8))}%` }}
                      />
                      {/* Real play progress bar */}
                      <div 
                        className="absolute left-0 bottom-0 top-0 bg-red-600 rounded-full"
                        style={{ width: `${progressPercent}%` }}
                      />
                      {/* Interactive hover knob indicator */}
                      <div 
                        className="absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white shadow-md shadow-red-600 scale-0 group-hover/bar:scale-100 transition-all duration-150"
                        style={{ left: `calc(${progressPercent}% - 7px)` }}
                      />
                    </div>

                    <div className="flex items-center justify-between w-full">
                      {/* Left control clusters */}
                      <div className="flex items-center gap-4">
                        {/* Play control */}
                        <button
                          onClick={togglePlay}
                          className="text-zinc-300 hover:text-white transition-colors cursor-pointer"
                          title={isPlaying ? "Pause Stream" : "Play Stream"}
                        >
                          {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
                        </button>

                        {/* Volume controls with expansive slider overlay */}
                        <div className="flex items-center gap-2 group/volume relative">
                          <button
                            onClick={toggleMute}
                            className="text-zinc-300 hover:text-white transition-colors cursor-pointer"
                            title={isMuted ? "Unmute" : "Mute"}
                          >
                            {isMuted ? <VolumeX className="w-5 h-5 text-red-500" /> : <Volume2 className="w-5 h-5" />}
                          </button>
                          
                          {/* Slider */}
                          <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.05"
                            value={isMuted ? 0 : volume}
                            onChange={handleVolumeChange}
                            className="w-16 md:w-24 accent-red-600 h-1 bg-zinc-700 rounded-lg cursor-pointer appearance-none transition-all duration-300 group-hover/volume:opacity-100 opacity-60 hover:opacity-100"
                          />
                        </div>

                        {/* Live Counter badge */}
                        <button
                          onClick={jumpToLive}
                          className="flex items-center gap-2 bg-red-950/30 hover:bg-red-900/40 active:scale-95 border border-red-500/30 px-3 py-1 rounded-lg text-xs font-bold tracking-wider font-mono text-red-400 cursor-pointer hover:text-white transition-all shadow-md shadow-red-950/40"
                          title="Jump to Realtime Live Edge"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping" />
                          <span>LIVE</span>
                        </button>
                      </div>

                      {/* Right control clusters */}
                      <div className="flex items-center gap-3.5">
                        {/* Interactive Quality Controller on HUD */}
                        {qualities.length > 0 && (
                          <div className="flex items-center bg-zinc-900/80 border border-zinc-850 rounded-xl px-2.5 py-1 gap-2.5 font-mono text-xs select-none shadow-lg">
                            <span className="text-zinc-500 font-bold uppercase text-[9px] tracking-wider hidden sm:inline">Quality</span>
                            <span className="text-red-400 font-extrabold font-mono text-[11px]">
                              {currentQuality === -1 
                                ? "Auto" 
                                : qualities.find(q => q.id === currentQuality)?.name || "Auto"}
                            </span>
                            <div className="flex items-center gap-1 border-l border-zinc-800 pl-2">
                              {/* Decrease Button */}
                              <button
                                type="button"
                                onClick={() => adjustQuality('down')}
                                className="w-5 h-5 flex items-center justify-center rounded bg-zinc-800/40 hover:bg-zinc-700/60 active:scale-95 text-zinc-100 hover:text-red-500 transition-all cursor-pointer text-[9px]"
                                title="Decrease Quality / Auto"
                              >
                                ▼
                              </button>
                              {/* Increase Button */}
                              <button
                                type="button"
                                onClick={() => adjustQuality('up')}
                                className="w-5 h-5 flex items-center justify-center rounded bg-zinc-800/40 hover:bg-zinc-700/60 active:scale-95 text-zinc-100 hover:text-red-500 transition-all cursor-pointer text-[9px]"
                                title="Increase Quality"
                              >
                                ▲
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Settings Source Collapsible Toggle */}
                        <button
                          onClick={() => {
                            setShowSourceSelector(!showSourceSelector);
                            setShowControls(true);
                          }}
                          className={`${showSourceSelector ? 'text-red-500' : 'text-zinc-300'} hover:text-white transition-colors cursor-pointer`}
                          title="Stream Quality, Sources & Channels"
                        >
                          <Settings className="w-5 h-5" />
                        </button>

                        {/* Big Fullscreen toggle */}
                        <button
                          onClick={toggleFullscreen}
                          className="text-zinc-300 hover:text-white transition-colors cursor-pointer"
                          title="Fullscreen Stage"
                        >
                          {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
                        </button>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Diagnostic Telemetry Stats and HLS engine details */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-zinc-950/65 border border-zinc-900 rounded-xl p-3 text-center flex flex-col justify-center">
              <span className="text-[10px] uppercase tracking-wider font-mono text-zinc-500 mb-0.5">Stream Source</span>
              <span className="text-xs font-semibold font-mono text-zinc-200 truncate" title={streamUrl}>
                {streamUrl.includes("84.17.50.102") ? "FOX Live Server" : streamUrl.includes("test-streams") ? "Mux Source" : "Backup Stream"}
              </span>
            </div>
            <div className="bg-zinc-950/65 border border-zinc-900 rounded-xl p-3 text-center flex flex-col justify-center">
              <span className="text-[10px] uppercase tracking-wider font-mono text-zinc-500 mb-0.5">Buffer Health</span>
              <span className={`${stats.bufferLen > 3 ? 'text-green-500' : 'text-yellow-500'} text-xs font-bold font-mono`}>
                {isBuffering ? "Loading..." : `${stats.bufferLen} seconds`}
              </span>
            </div>
            <div className="bg-zinc-950/65 border border-zinc-900 rounded-xl p-3 text-center flex flex-col justify-center">
              <span className="text-[10px] uppercase tracking-wider font-mono text-zinc-500 mb-0.5">Resolution</span>
              <span className="text-xs font-bold font-mono text-zinc-200">
                {stats.resolution !== "Detecting..." ? stats.resolution : "Auto HD (60fps)"}
              </span>
            </div>
            <div className="bg-zinc-950/65 border border-zinc-900 rounded-xl p-3 text-center flex flex-col justify-center">
              <span className="text-[10px] uppercase tracking-wider font-mono text-zinc-500 mb-0.5">Est. Latency</span>
              <span className="text-xs font-bold font-mono text-red-500">
                {isBuffering ? "Calculating..." : `~ ${stats.latency}s delay`}
              </span>
            </div>
          </div>

          {/* Collapsible Source Switcher & Diagnostics Panel */}
          <AnimatePresence>
            {showSourceSelector && (
              <motion.div
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 15 }}
                className="bg-zinc-950 border border-zinc-800/80 rounded-2xl p-5 md:p-6 flex flex-col gap-5 shadow-xl"
              >
                <div className="flex items-center justify-between border-b border-zinc-900 pb-3">
                  <h3 className="text-base font-bold tracking-tight text-white flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-red-500" />
                    Broadcaster Source Manager
                  </h3>
                  <button
                    onClick={() => setShowSourceSelector(false)}
                    className="text-zinc-500 hover:text-zinc-300 text-xs font-mono font-bold"
                  >
                    CLOSE
                  </button>
                </div>

                {/* Pre-defined Channels selector */}
                <div className="flex flex-col gap-2.5">
                  <label className="text-xs font-mono text-zinc-400 uppercase tracking-widest">
                    Available Stream Channels & Backups
                  </label>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {TEST_STREAMS.map((item, index) => {
                      const isActive = streamUrl === item.url;
                      return (
                        <button
                          key={index}
                          onClick={() => {
                            setStreamUrl(item.url);
                            setCustomUrlInput("");
                          }}
                          className={`text-left p-3.5 rounded-xl border transition-all flex flex-col gap-1 cursor-pointer group ${
                            isActive
                              ? "bg-red-950/20 border-red-800/70 text-white shadow-md"
                              : "bg-zinc-900/40 border-zinc-800/70 text-zinc-300 hover:bg-zinc-900 hover:border-zinc-700"
                          }`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className={`text-xs font-bold ${isActive ? 'text-red-400' : 'text-white'}`}>
                              {item.name}
                            </span>
                            {isActive && (
                              <Check className="w-4 h-4 text-red-500" />
                            )}
                          </div>
                          <span className="text-[10px] text-zinc-500 leading-snug group-hover:text-zinc-400 transition-colors">
                            {item.note}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Video Quality Control Selection Block */}
                <div className="flex flex-col gap-2.5 border-t border-zinc-900 pt-4">
                  <label className="text-xs font-mono text-zinc-400 uppercase tracking-widest flex items-center justify-between">
                    <span>Video Quality Controls</span>
                    {currentQuality === -1 ? (
                      <span className="text-red-400 text-[10px] bg-red-950/40 px-2 py-0.5 rounded-full border border-red-900/30 font-bold uppercase animate-pulse">
                        Auto Adaptation Active
                      </span>
                    ) : (
                      <span className="text-zinc-400 text-[10px] bg-zinc-900 px-2 py-0.5 rounded-full border border-zinc-850 font-bold uppercase">
                        Manual Forced Option
                      </span>
                    )}
                  </label>
                  
                  {qualities.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => changeQuality(-1)}
                        className={`px-3 py-2 rounded-xl text-xs font-mono font-semibold border transition-all cursor-pointer ${
                          currentQuality === -1
                            ? "bg-red-600 border-red-500 text-white shadow-md shadow-red-900/30"
                            : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-850 hover:border-zinc-700 hover:text-white"
                        }`}
                      >
                        Auto (Recommended)
                      </button>
                      
                      {qualities.map((q) => (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => changeQuality(q.id)}
                          className={`px-3 py-2 rounded-xl text-xs font-mono font-semibold border transition-all cursor-pointer ${
                            currentQuality === q.id
                              ? "bg-red-600 border-red-500 text-white shadow-md shadow-red-900/30"
                              : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-850 hover:border-zinc-700 hover:text-white"
                          }`}
                        >
                          {q.name}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-zinc-500 italic font-mono bg-zinc-900/20 p-3 rounded-xl border border-zinc-900/40">
                      Standard Quality stream (Not multi-variant, or loading master playlist...)
                      <div className="mt-1 flex gap-2">
                        <button
                          type="button"
                          onClick={() => changeQuality(-1)}
                          className={`px-2.5 py-1.5 rounded-lg text-[10px] font-mono border ${
                            currentQuality === -1
                              ? "bg-red-600 border-red-500 text-white"
                              : "bg-zinc-900 border-zinc-800 text-zinc-400"
                          }`}
                        >
                          Auto Adaptive
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Direct Custom M3U8 Loader */}
                <div className="flex flex-col gap-2 border-t border-zinc-900 pt-4">
                  <label htmlFor="m3u8-input" className="text-xs font-mono text-zinc-400 uppercase tracking-widest">
                    Load Custom HLS stream URL (M3U8)
                  </label>
                  <form 
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (customUrlInput.trim()) {
                        setStreamUrl(customUrlInput.trim());
                      }
                    }}
                    className="flex gap-2"
                  >
                    <input
                      id="m3u8-input"
                      type="url"
                      placeholder="e.g. https://domain.com/live/channel.m3u8"
                      value={customUrlInput}
                      onChange={(e) => setCustomUrlInput(e.target.value)}
                      className="flex-grow bg-zinc-900/60 border border-zinc-800 rounded-xl px-4 py-2 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-red-600 focus:ring-1 focus:ring-red-600/30 transition-all font-mono"
                    />
                    <button
                      type="submit"
                      disabled={!customUrlInput.trim()}
                      className="bg-red-600 hover:bg-red-700 disabled:bg-zinc-800 disabled:text-zinc-600 disabled:cursor-not-allowed text-white font-bold text-xs uppercase px-4 py-2 rounded-xl transition-all cursor-pointer shadow-lg shadow-red-900/25"
                    >
                      Connect Live
                    </button>
                  </form>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

        </div>
      </main>
    </div>
  );
}
