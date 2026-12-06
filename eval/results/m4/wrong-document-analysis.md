# Wrong-document / ranking failure analysis (Milestone 4)

Corpus: 13 papers, section_v1 chunks, gemini-embedding-2. A case = the first labelled-relevant chunk is not at rank 1.

## dense — 20 cases

| category | count |
|---|---|
| cross-paper | 4 |
| within-paper: table/number-dense chunk of… | 7 |
| label strictness | 3 |
| within-paper: related section of… | 6 |

| id | type | target | first relevant | cause | top outranking chunk |
|---|---|---|---|---|---|
| F03 | factual | bert | 2 | cross-paper: sibling paper restates the target's facts (RoBERTa §2 summarises BERT's BooksCorpus + Wikipedia data) | roberta#8 [2.3 Training Objectives] During pretraining, BERT uses two objectives: BERT is trained on a combination of B_OOKC_OR- PUS (Zhu et al.,  |
| F04 | factual | roberta | 3 | within-paper: table/number-dense chunk of the same section outranks the prose answer | roberta#22 [4.4 Text Encoding] To help disentangle the importance of these factors from other modeling choices (e.g., the pre- 8Large batch t |
| F05 | factual | roberta | 4 | label strictness: an outranking chunk of the target paper contains the labelled evidence phrase on an unlabelled page | roberta#12 [3.2 Data] results depend on a several task-specific modifica- We consider five English-language corpora of tions, which  |
| F06 | factual | t5 | 5 | within-paper: related section of the same paper (background/intro/neighbouring subsection) outranks the answer chunk | t5#8 [2. Setup] Before presenting the results from our large-scale empirical study, we review the necessary background topics  |
| P02 | paraphrase | reformer | 2 | within-paper: table/number-dense chunk of the same section outranks the prose answer | reformer#14 [3 REVERSIBLE TRANSFORMER] y_1 = x_1 + F (x_2) y_2 = x_2 + G(y_1) (7) A layer can be reversed by subtracting (rather than adding) the re |
| P04 | paraphrase | transformer_xl | 3 | cross-paper: sibling paper describes the target method (XLNet §2.4 'Incorporating ideas from Transformer-XL') | transformer_xl#2 [1 Introduction] To address the aforementioned limitations of ∗Equal contribution. Order determined by swapping the fixed-lengt |
| I01 | identifier | performer | 15 | within-paper: table/number-dense chunk of the same section outranks the prose answer | performer#5 [2 FAVOR+ MECHANISM & POSITIVE ORTHOGONAL RANDOM FEATURES] Below we describe in detail the FAVOR+ mechanism - the backbone of the Performe |
| I02 | identifier | longformer | 2 | label strictness: an outranking chunk of the target paper contains the labelled evidence phrase on an unlabelled page | longformer#26 [6.4 Results] eveld et al., 2020). Model ans. supp. joint 7 Longformer-Encoder-Decoder (LED) SAE (Tu et al., 2019) C2F Re |
| I03 | identifier | reformer | 2 | within-paper: related section of the same paper (background/intro/neighbouring subsection) outranks the answer chunk | reformer#28 [A MULTI-ROUND LSH ATTENTION] In this section we describe in more detail the multi-hash version of our LSH attention mechanism. We first r |
| N01 | numeric | bert | 2 | within-paper: table/number-dense chunk of the same section outranks the prose answer | bert#22 [4.2 SQuAD v1.1] 10https://gluebenchmark.com/leaderboard 11QANet is described in Yu et al. (2018), but the system has improved  |
| N03 | numeric | roberta | 3 | within-paper: table/number-dense chunk of the same section outranks the prose answer | roberta#40 [A Full results on GLUE] In Table 8 we present the full set of development set results for RoBERTa. We present results for a LARGE conf |
| N04 | numeric | distilbert | 2 | within-paper: related section of the same paper (background/intro/neighbouring subsection) outranks the answer chunk | distilbert#11 [4.1 Downstream task benchmark] Downstream tasks We further study the performances of DistilBERT on several downstream tasks under effic |
| M01 | methodology | t5 | 6 | within-paper: table/number-dense chunk of the same section outranks the prose answer | t5#56 [3.3.4 Corrupting Spans] 72.23 26.88 39.40 27.53 10 82.85 19.33 81.84 70.44 26.79 39.49 27.69 randomly to satisfy these specified pa |
| M02 | methodology | longformer | 2 | within-paper: related section of the same paper (background/intro/neighbouring subsection) outranks the answer chunk | longformer#7 [1 Introduction] Dilated Sliding Window To further increase the receptive field without increasing computation, the sliding win |
| M04 | methodology | bert | 3 | within-paper: related section of the same paper (background/intro/neighbouring subsection) outranks the answer chunk | bert#12 [3 BERT] experiments, we mask 15% of all WordPiece to- We use WordPiece embeddings (Wu et al., kens in each sequence at |
| W01 | which-paper | t5 | 2 | within-paper: related section of the same paper (background/intro/neighbouring subsection) outranks the answer chunk | t5#13 [2.2 The Colossal Clean Crawled Corpus] Much of the previous work on transfer learning for NLP makes use of large unlabeled data sets for unsupe |
| W03 | which-paper | xlnet | 4 | cross-paper: query names a different paper (asks which paper uses Transformer-XL ideas; Transformer-XL's own abstract/intro match the entity) | xlnet#13 [2.4 Incorporating Ideas from Transformer-XL] Since our objective function fits in the AR framework, we incorporate the state-of-the-art AR l |
| W04 | which-paper | distilbert | 3 | label strictness: an outranking chunk of the target paper contains the labelled evidence phrase on an unlabelled page | distilbert#5 [2 Knowledge distillation] The final training objective is a linear combination of the distillation loss L_ce with the supervised trainin |
| D03 | confusable | roberta | 4 | within-paper: table/number-dense chunk of the same section outranks the prose answer | roberta#22 [4.4 Text Encoding] To help disentangle the importance of these factors from other modeling choices (e.g., the pre- 8Large batch t |
| A02 | adversarial | bert | 2 | cross-paper: citation of the target with the same value (T5 §3.3.3: '15%, the value used in BERT') | t5#54 [3.3.3 Varying the Corruption Rate] So far, we have been corrupting 15% of the tokens, the value used in BERT (Devlin et al., 2018). Again, sinc |

## soft-score(β=2,rep) — 18 cases

| category | count |
|---|---|
| within-paper: table/number-dense chunk of… | 7 |
| label strictness | 3 |
| within-paper: related section of… | 7 |
| cross-paper | 1 |

| id | type | target | first relevant | cause | top outranking chunk |
|---|---|---|---|---|---|
| F04 | factual | roberta | 3 | within-paper: table/number-dense chunk of the same section outranks the prose answer | roberta#22 [4.4 Text Encoding] To help disentangle the importance of these factors from other modeling choices (e.g., the pre- 8Large batch t |
| F05 | factual | roberta | 4 | label strictness: an outranking chunk of the target paper contains the labelled evidence phrase on an unlabelled page | roberta#12 [3.2 Data] results depend on a several task-specific modifica- We consider five English-language corpora of tions, which  |
| F06 | factual | t5 | 5 | within-paper: related section of the same paper (background/intro/neighbouring subsection) outranks the answer chunk | t5#8 [2. Setup] Before presenting the results from our large-scale empirical study, we review the necessary background topics  |
| P02 | paraphrase | reformer | 2 | within-paper: table/number-dense chunk of the same section outranks the prose answer | reformer#14 [3 REVERSIBLE TRANSFORMER] y_1 = x_1 + F (x_2) y_2 = x_2 + G(y_1) (7) A layer can be reversed by subtracting (rather than adding) the re |
| P04 | paraphrase | transformer_xl | 2 | within-paper: related section of the same paper (background/intro/neighbouring subsection) outranks the answer chunk | transformer_xl#2 [1 Introduction] To address the aforementioned limitations of ∗Equal contribution. Order determined by swapping the fixed-lengt |
| I01 | identifier | performer | 15 | within-paper: table/number-dense chunk of the same section outranks the prose answer | performer#5 [2 FAVOR+ MECHANISM & POSITIVE ORTHOGONAL RANDOM FEATURES] Below we describe in detail the FAVOR+ mechanism - the backbone of the Performe |
| I02 | identifier | longformer | 2 | label strictness: an outranking chunk of the target paper contains the labelled evidence phrase on an unlabelled page | longformer#26 [6.4 Results] eveld et al., 2020). Model ans. supp. joint 7 Longformer-Encoder-Decoder (LED) SAE (Tu et al., 2019) C2F Re |
| I03 | identifier | reformer | 2 | within-paper: related section of the same paper (background/intro/neighbouring subsection) outranks the answer chunk | reformer#28 [A MULTI-ROUND LSH ATTENTION] In this section we describe in more detail the multi-hash version of our LSH attention mechanism. We first r |
| N01 | numeric | bert | 2 | within-paper: table/number-dense chunk of the same section outranks the prose answer | bert#22 [4.2 SQuAD v1.1] 10https://gluebenchmark.com/leaderboard 11QANet is described in Yu et al. (2018), but the system has improved  |
| N03 | numeric | roberta | 3 | within-paper: table/number-dense chunk of the same section outranks the prose answer | roberta#40 [A Full results on GLUE] In Table 8 we present the full set of development set results for RoBERTa. We present results for a LARGE conf |
| N04 | numeric | distilbert | 2 | within-paper: related section of the same paper (background/intro/neighbouring subsection) outranks the answer chunk | distilbert#11 [4.1 Downstream task benchmark] Downstream tasks We further study the performances of DistilBERT on several downstream tasks under effic |
| M01 | methodology | t5 | 6 | within-paper: table/number-dense chunk of the same section outranks the prose answer | t5#56 [3.3.4 Corrupting Spans] 72.23 26.88 39.40 27.53 10 82.85 19.33 81.84 70.44 26.79 39.49 27.69 randomly to satisfy these specified pa |
| M02 | methodology | longformer | 2 | within-paper: related section of the same paper (background/intro/neighbouring subsection) outranks the answer chunk | longformer#7 [1 Introduction] Dilated Sliding Window To further increase the receptive field without increasing computation, the sliding win |
| M04 | methodology | bert | 3 | within-paper: related section of the same paper (background/intro/neighbouring subsection) outranks the answer chunk | bert#12 [3 BERT] experiments, we mask 15% of all WordPiece to- We use WordPiece embeddings (Wu et al., kens in each sequence at |
| W01 | which-paper | t5 | 2 | within-paper: related section of the same paper (background/intro/neighbouring subsection) outranks the answer chunk | t5#13 [2.2 The Colossal Clean Crawled Corpus] Much of the previous work on transfer learning for NLP makes use of large unlabeled data sets for unsupe |
| W03 | which-paper | xlnet | 4 | cross-paper: query names a different paper (asks which paper uses Transformer-XL ideas; Transformer-XL's own abstract/intro match the entity) | transformer_xl#0 [Abstract] Zihang Dai^∗12, Zhilin Yang^∗12, Yiming Yang^1, Jaime Carbonell^1, Quoc V. Le^2, Ruslan Salakhutdinov^1 1Carne |
| W04 | which-paper | distilbert | 3 | label strictness: an outranking chunk of the target paper contains the labelled evidence phrase on an unlabelled page | distilbert#5 [2 Knowledge distillation] The final training objective is a linear combination of the distillation loss L_ce with the supervised trainin |
| D03 | confusable | roberta | 4 | within-paper: table/number-dense chunk of the same section outranks the prose answer | roberta#22 [4.4 Text Encoding] To help disentangle the importance of these factors from other modeling choices (e.g., the pre- 8Large batch t |

## Interpretation
- Cross-paper outranking is rare (see counts). The Milestone 3 "wrong-document share ≈ 0.33" on the BERT question set is mostly **filler**: single-fact questions have one or two relevant chunks, so ranks 2–5 are necessarily non-relevant and often come from sibling papers; that is context pollution *below* the answer, not the answer being outranked.
- The dominant failure is **within-paper ranking**: the right paper is found, but a related section of it (introduction, background, neighbouring subsection, results table) outranks the passage that states the answer. Document routing cannot fix this; it needs finer-grained matching (smaller children — parent-child) or a passage-level reranker.
- Some cases are **label strictness** (the outranking chunk contains the labelled phrase on a page the label did not list). Labels were NOT edited to fit the retriever; these cases are reported, not removed.
