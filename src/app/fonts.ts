import { Geist, Geist_Mono, Nanum_Pen_Script, Newsreader, STIX_Two_Text } from "next/font/google";

/*
 * Four voices, one product (DESIGN.md): Geist for the interface, Newsreader for headings, claims and answers,
 * STIX Two Text for anything quoted from a paper, Nanum Pen Script for a researcher's own handwriting.
 */
const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], preload: false });
const newsreader = Newsreader({ variable: "--font-news", subsets: ["latin"], axes: ["opsz"] });
const stix = STIX_Two_Text({ variable: "--font-stix", subsets: ["latin"], weight: ["400", "600"], style: ["normal", "italic"], preload: false });
const nanum = Nanum_Pen_Script({ variable: "--font-hand", subsets: ["latin"], weight: "400", preload: false, adjustFontFallback: false });

export const fonts = [geistSans, geistMono, newsreader, stix, nanum].map((f) => f.variable).join(" ");
