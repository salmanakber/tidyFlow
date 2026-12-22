
import type { Metadata } from 'next'
import localFont from 'next/font/local'
import './globals.css'
import RootClientProviders from './providers'

const plusJakarta = localFont({
  src: [
    { path: '../public/fonts/jakarta-400.ttf', weight: '400' },
    { path: '../public/fonts/jakarta-500.ttf', weight: '500' },
    { path: '../public/fonts/jakarta-600.ttf', weight: '600' },
    { path: '../public/fonts/jakarta-700.ttf', weight: '700' },
    { path: '../public/fonts/jakarta-800.ttf', weight: '800' },
  ],
  variable: '--font-plus-jakarta',
  display: 'swap',
})

const inter = localFont({
  src: [
    { path: '../public/fonts/inter-400.ttf', weight: '400' },
    { path: '../public/fonts/inter-500.ttf', weight: '500' },
    { path: '../public/fonts/inter-600.ttf', weight: '600' },
    { path: '../public/fonts/inter-700.ttf', weight: '700' },
  ],
  variable: '--font-inter',
  display: 'swap',
})

const jetbrainsMono = localFont({
  src: [
    { path: '../public/fonts/jetbrains-400.ttf', weight: '400' },
    { path: '../public/fonts/jetbrains-500.ttf', weight: '500' },
    { path: '../public/fonts/jetbrains-600.ttf', weight: '600' },
    { path: '../public/fonts/jetbrains-700.ttf', weight: '700' },
  ],
  variable: '--font-jetbrains-mono',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'TidyFlow - Cleaning Management Platform',
  description: 'Cloud-based cleaning and property management platform',
  icons: {
    icon: [
      { url: '/assets/new-icon.png', type: 'image/png' },
    ],
    apple: '/assets/new-icon.png',
  },
  openGraph: {
    title: 'TidyFlow - Cleaning Management Platform',
    description: 'Cloud-based cleaning and property management platform',
    url: 'https://tidyflowapp.com',
    siteName: 'TidyFlow',
    images: [
      {
        url: '/assets/new-icon.png',
        width: 512,
        height: 512,
        alt: 'TidyFlow',
      },
    ],
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className="light" suppressHydrationWarning>
      <body className={`${plusJakarta.variable} ${inter.variable} ${jetbrainsMono.variable} font-sans`}>
        <RootClientProviders>{children}</RootClientProviders>
      </body>
    </html>
  )
}
