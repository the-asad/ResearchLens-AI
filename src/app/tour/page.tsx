import type { Metadata } from "next";
import { Backdrop } from "@/components/app/backdrop";
import { Footer } from "@/components/landing/footer";
import { SiteHeader } from "@/components/landing/site-header";
import { TourPlayer } from "./tour-player";
import "@/components/landing/home.css";
import "@/components/landing/story.css";
import "@/components/landing/scenes.css";
import "./tour.css";

export const metadata: Metadata = {
  title: "Product tour",
  description: "Thirteen short steps, from uploading a paper to a verdict you can trace to its page.",
};

/* A guided tour drawn entirely from local content: no account, no requests, nothing is saved. */
export default function TourPage() {
  return (
    <div className="home tour">
      <Backdrop />
      <a href="#main" className="skip">Skip to content</a>
      <SiteHeader base="/" />
      <main id="main" tabIndex={-1}>
        <TourPlayer />
      </main>
      <Footer base="/" />
    </div>
  );
}
