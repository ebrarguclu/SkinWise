import { Outlet, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import Navbar from '../components/Navbar.jsx'
import Footer from '../components/Footer.jsx'
import ChatWidget from '../components/ChatWidget.jsx'

export default function MainLayout() {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return (
    <>
      <Navbar />
      <main className="container main">
        <Outlet />
      </main>
      <Footer />
      {/* Live chat on every store page; it stays open while the customer changes page (DP-71) */}
      <ChatWidget />
    </>
  )
}
