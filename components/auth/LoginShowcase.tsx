"use client"

import { useEffect, useRef, useState } from "react"

const SLIDES = [
  { src: "/login/slide-1.jpg", alt: "Facility floor cleaning in modern commercial corridor" },
  { src: "/login/slide-2.jpg", alt: "Commercial glass building window cleaning crew" },
  { src: "/login/slide-3.jpg", alt: "Exterior cleaning crew working at modern building entrance" },
  { src: "/login/slide-4.jpg", alt: "Commercial yellow floor care bucket and mop equipment" },
]

const FEATURE_SLIDE_COUNT = 4

export default function LoginShowcase() {
  const visualRef = useRef<HTMLElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const carouselRef = useRef<HTMLDivElement>(null)
  const [bgIndex, setBgIndex] = useState(0)
  const [featureIndex, setFeatureIndex] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setBgIndex((value) => (value + 1) % SLIDES.length)
    }, 5500)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    let timer = window.setInterval(() => {
      setFeatureIndex((value) => (value + 1) % FEATURE_SLIDE_COUNT)
    }, 4200)
    const carousel = carouselRef.current
    const pause = () => window.clearInterval(timer)
    const resume = () => {
      window.clearInterval(timer)
      timer = window.setInterval(() => {
        setFeatureIndex((value) => (value + 1) % FEATURE_SLIDE_COUNT)
      }, 4200)
    }
    carousel?.addEventListener("mouseenter", pause)
    carousel?.addEventListener("mouseleave", resume)
    return () => {
      window.clearInterval(timer)
      carousel?.removeEventListener("mouseenter", pause)
      carousel?.removeEventListener("mouseleave", resume)
    }
  }, [])

  useEffect(() => {
    const visual = visualRef.current
    const stage = stageRef.current
    if (!visual || !stage) return

    const onMove = (event: MouseEvent) => {
      if (window.innerWidth <= 1024) return
      const rect = visual.getBoundingClientRect()
      const x = (event.clientX - rect.left) / rect.width - 0.5
      const y = (event.clientY - rect.top) / rect.height - 0.5
      stage.style.transform = `translate3d(${-x * 22}px, ${-y * 18}px, 0)`
    }
    const onLeave = () => {
      stage.style.transform = "translate3d(0, 0, 0)"
    }
    visual.addEventListener("mousemove", onMove)
    visual.addEventListener("mouseleave", onLeave)
    return () => {
      visual.removeEventListener("mousemove", onMove)
      visual.removeEventListener("mouseleave", onLeave)
    }
  }, [])

  return (
    <aside className="visual-side" ref={visualRef} aria-label="Tidyflow Cleaning Platform Highlights">
      <div className="parallax-stage" ref={stageRef}>
        {SLIDES.map((slide, index) => (
          <img
            key={slide.src}
            className={`bg-slide${bgIndex === index ? " active" : ""}`}
            src={slide.src}
            alt={slide.alt}
          />
        ))}
      </div>

      <div className="light-shadow-scrim" />
      <div className="amber-sunlight" />

      <div className="visual-top">
        <div className="sync-badge">
          <span className="sync-dot" />
          <span>Live Mobile Crew Sync</span>
        </div>
      </div>

      <div className="visual-bottom">
        <div className="editorial-head">
          <div className="eyebrow">Built for Cleaning Companies</div>
          <h2 className="editorial-title">
            The complete AI-powered stack for modern cleaning operations.
          </h2>
        </div>

        <div className="carousel-viewport" ref={carouselRef}>
          <div className="carousel-track" style={{ transform: `translateX(-${featureIndex * 100}%)` }}>
            <div className="feature-slide">
              <div className="feature-item">
                <div className="f-graphic">
                  <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                    <rect x="4" y="7" width="24" height="23" rx="3" fill="rgba(255,184,0,0.14)" stroke="#FFFFFF" strokeWidth="1.6" />
                    <path d="M4 13H28" stroke="#FFFFFF" strokeWidth="1.6" />
                    <path d="M10 4V9M22 4V9" stroke="#FFB800" strokeWidth="2" strokeLinecap="round" />
                    <path d="M27 21L28.4 24.6L32 26L28.4 27.4L27 31L25.6 27.4L22 26L25.6 24.6L27 21Z" fill="#FFB800" />
                    <path d="M10 19H18M10 24H15" stroke="rgba(255,255,255,0.75)" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </div>
                <div className="f-text">
                  <div className="f-title">Smart Scheduling &amp; AI Assignment</div>
                  <div className="f-desc">Auto-match shifts to nearby available cleaners in one click.</div>
                </div>
              </div>
              <div className="feature-item">
                <div className="f-graphic">
                  <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                    <rect x="9" y="4" width="18" height="28" rx="3" fill="rgba(255,184,0,0.14)" stroke="#FFFFFF" strokeWidth="1.6" />
                    <circle cx="18" cy="27.5" r="1.4" fill="#FFB800" />
                    <path d="M13 13C15.8 10.6 20.2 10.6 23 13" stroke="#FFB800" strokeWidth="1.8" strokeLinecap="round" />
                    <path d="M15.5 16.5C16.9 15.3 19.1 15.3 20.5 16.5" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
                    <path d="M14 21L17 23.5L22.5 18" stroke="#FFB800" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
                <div className="f-text">
                  <div className="f-title">Offline-First Mobile App</div>
                  <div className="f-desc">Checklists &amp; job logs work offline and sync automatically.</div>
                </div>
              </div>
              <div className="feature-item">
                <div className="f-graphic">
                  <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                    <ellipse cx="18" cy="27" rx="12" ry="4.5" fill="rgba(255,184,0,0.16)" stroke="#FFB800" strokeWidth="1.5" strokeDasharray="3 2.5" />
                    <path d="M18 5C13.6 5 10 8.5 10 13C10 18.8 18 26 18 26C18 26 26 18.8 26 13C26 8.5 22.4 5 18 5Z" fill="rgba(255,255,255,0.12)" stroke="#FFFFFF" strokeWidth="1.7" />
                    <circle cx="18" cy="13" r="3" fill="#FFB800" />
                  </svg>
                </div>
                <div className="f-text">
                  <div className="f-title">GPS Geofencing</div>
                  <div className="f-desc">Verified clock-ins only when cleaners arrive on site.</div>
                </div>
              </div>
            </div>

            <div className="feature-slide">
              <div className="feature-item">
                <div className="f-graphic">
                  <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                    <path d="M5 12C5 10.3 6.3 9 8 9H12L14 6H22L24 9H28C29.7 9 31 10.3 31 12V26C31 27.7 29.7 29 28 29H8C6.3 29 5 27.7 5 26V12Z" fill="rgba(255,184,0,0.14)" stroke="#FFFFFF" strokeWidth="1.6" />
                    <circle cx="18" cy="19" r="5.5" stroke="#FFB800" strokeWidth="1.8" />
                    <path d="M15.8 19L17.3 20.5L20.5 17.3" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
                <div className="f-text">
                  <div className="f-title">AI Photo Quality Verification</div>
                  <div className="f-desc">Instant AI review of after-clean photos against site standards.</div>
                </div>
              </div>
              <div className="feature-item">
                <div className="f-graphic">
                  <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                    <path d="M8 5H22L28 11V31H8V5Z" fill="rgba(255,184,0,0.14)" stroke="#FFFFFF" strokeWidth="1.6" strokeLinejoin="round" />
                    <path d="M22 5V11H28" stroke="#FFFFFF" strokeWidth="1.6" strokeLinejoin="round" />
                    <path d="M13 18H23M13 23H19" stroke="rgba(255,255,255,0.75)" strokeWidth="1.6" strokeLinecap="round" />
                    <circle cx="24" cy="25" r="5" fill="#081122" stroke="#FFB800" strokeWidth="1.6" />
                    <path d="M22 25L23.5 26.5L26.5 23.5" stroke="#FFB800" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </div>
                <div className="f-text">
                  <div className="f-title">Professional Client Reports</div>
                  <div className="f-desc">Branded PDF &amp; live inspection proof sent straight to clients.</div>
                </div>
              </div>
              <div className="feature-item">
                <div className="f-graphic">
                  <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                    <rect x="4" y="6" width="28" height="24" rx="2.5" fill="rgba(255,184,0,0.14)" stroke="#FFFFFF" strokeWidth="1.6" />
                    <path d="M4 12H32" stroke="#FFFFFF" strokeWidth="1.6" />
                    <circle cx="8" cy="9" r="1" fill="#FFB800" />
                    <circle cx="11.5" cy="9" r="1" fill="#FFB800" />
                    <path d="M13 18L10 21L13 24M23 18L26 21L23 24" stroke="#FFB800" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M19.5 17L16.5 25" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </div>
                <div className="f-text">
                  <div className="f-title">Website Booking Embed</div>
                  <div className="f-desc">Embed instant quote &amp; booking forms directly on your website.</div>
                </div>
              </div>
            </div>

            <div className="feature-slide">
              <div className="feature-item">
                <div className="f-graphic">
                  <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                    <rect x="5" y="6" width="26" height="24" rx="2" fill="rgba(255,184,0,0.14)" stroke="#FFFFFF" strokeWidth="1.6" />
                    <path d="M5 13H31M5 20H31M14 13V30" stroke="rgba(255,255,255,0.55)" strokeWidth="1.4" />
                    <path d="M21 24H27M24.5 21.5L27 24L24.5 26.5" stroke="#FFB800" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M27 17H21M23.5 14.5L21 17L23.5 19.5" stroke="#FFB800" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
                <div className="f-text">
                  <div className="f-title">Two-Way Google Sheets Sync</div>
                  <div className="f-desc">Live bidirectional sync for schedules, hours &amp; job sheets.</div>
                </div>
              </div>
              <div className="feature-item">
                <div className="f-graphic">
                  <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                    <circle cx="15" cy="18" r="10" fill="rgba(255,184,0,0.14)" stroke="#FFFFFF" strokeWidth="1.6" />
                    <path d="M15 12V18L19 20.5" stroke="#FFB800" strokeWidth="1.8" strokeLinecap="round" />
                    <circle cx="26" cy="24" r="6" fill="#081122" stroke="#FFB800" strokeWidth="1.6" />
                    <path d="M26 21V27M24.2 22.8H27.2C27.8 22.8 28.2 23.2 28.2 23.7C28.2 24.3 27.8 24.6 27.2 24.6H24.8C24.2 24.6 23.8 25 23.8 25.5C23.8 26.1 24.2 26.4 24.8 26.4H27.8" stroke="#FFFFFF" strokeWidth="1.3" strokeLinecap="round" />
                  </svg>
                </div>
                <div className="f-text">
                  <div className="f-title">Payroll &amp; Hours Management</div>
                  <div className="f-desc">Approve timesheets, overtime &amp; export clean payroll runs.</div>
                </div>
              </div>
              <div className="feature-item">
                <div className="f-graphic">
                  <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                    <rect x="4" y="7" width="21" height="15" rx="2" fill="rgba(255,184,0,0.14)" stroke="#FFFFFF" strokeWidth="1.6" />
                    <path d="M2 25H20" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
                    <rect x="22" y="13" width="10" height="17" rx="2" fill="#081122" stroke="#FFB800" strokeWidth="1.7" />
                    <circle cx="27" cy="27" r="1" fill="#FFB800" />
                  </svg>
                </div>
                <div className="f-text">
                  <div className="f-title">Cross-Platform Availability</div>
                  <div className="f-desc">Seamless across Web, iOS &amp; Android for office and field crews.</div>
                </div>
              </div>
            </div>

            <div className="feature-slide two-col">
              <div className="feature-item">
                <div className="f-graphic">
                  <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                    <rect x="5" y="21" width="5" height="9" fill="rgba(255,255,255,0.22)" stroke="#FFFFFF" strokeWidth="1.4" />
                    <rect x="14" y="16" width="5" height="14" fill="rgba(255,255,255,0.22)" stroke="#FFFFFF" strokeWidth="1.4" />
                    <rect x="23" y="11" width="5" height="19" fill="rgba(255,184,0,0.28)" stroke="#FFB800" strokeWidth="1.6" />
                    <path d="M6 15L15 10L21 12L30 5" stroke="#FFB800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx="30" cy="5" r="2.2" fill="#FFB800" />
                  </svg>
                </div>
                <div className="f-text">
                  <div className="f-title">AI Business Insights</div>
                  <div className="f-desc">Track site profitability, crew efficiency, and client retention in real time.</div>
                </div>
              </div>
              <div className="feature-item">
                <div className="f-graphic">
                  <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                    <rect x="7" y="11" width="22" height="17" rx="3" fill="rgba(255,184,0,0.14)" stroke="#FFFFFF" strokeWidth="1.6" />
                    <path d="M18 5V11" stroke="#FFB800" strokeWidth="1.8" strokeLinecap="round" />
                    <circle cx="18" cy="4.5" r="2" fill="#FFB800" />
                    <circle cx="13.5" cy="19" r="2" fill="#FFB800" />
                    <circle cx="22.5" cy="19" r="2" fill="#FFB800" />
                    <path d="M14 23.5H22" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </div>
                <div className="f-text">
                  <div className="f-title">AI Workforce</div>
                  <div className="f-desc">Autonomous AI assistants handle dispatch updates, reminders &amp; follow-ups.</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  )
}
