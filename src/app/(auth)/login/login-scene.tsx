"use client";

import { useRef } from "react";
import { Connector } from "@/components/connector";
import { HeadsQuote, Lines, Sheet } from "@/components/landing/parts";

/** Paper, marked sentence, citation: the way back in, drawn once when the page opens. */
export function LoginScene() {
  const root = useRef<HTMLDivElement>(null);
  return (
    <div className="auth-pic login-pic" ref={root} aria-hidden>
      <Sheet className="login-under"><Lines w={[100, 92, 97]} /></Sheet>
      <Sheet className="login-page" page="5">
        <p className="paper-h">3.2.2&ensp;Multi-Head Attention</p>
        <Lines w={[100, 96, 99, 62]} />
        <p className="paper-p"><mark data-c="line"><HeadsQuote /></mark></p>
        <Lines w={[98, 100, 70, 96]} />
        <p className="paper-eq">MultiHead(<i>Q</i>, <i>K</i>, <i>V</i>) = Concat(head<sub>1</sub>, …, head<sub>h</sub>)<i>W<sup>O</sup></i></p>
        <Lines w={[100, 92, 100, 40]} />
        <span className="page-tab">p. 5</span>
      </Sheet>
      <p className="login-note hand">same number in Table 3</p>
      <Connector root={root} from='[data-c="line"]' to='[data-c="work"]' route="drop" />
      <div className="login-work glass" data-c="work">
        <p className="login-folder">Transformer reading</p>
        <p className="quiet">How many attention heads does the base Transformer use?</p>
        <p className="login-answer">8 parallel attention heads. <span className="chip">E1</span></p>
        <p className="login-source"><span>Attention Is All You Need</span><span>Page 5</span></p>
      </div>
    </div>
  );
}
