# M13-T04 accessibility and visual control report

The Node harness now emits a visual baseline result that keeps five claims separate: fixture kind, browser
and viewport, automated pixel result, semantic-accessibility result, and human-review status.

Self-test results:

- byte-identical simulated artifacts with zero changed pixels produce `automatedVisual: pass`;
- an intentional over-threshold change produces `automatedVisual: fail`;
- the result records fingerprints, pixel/ratio thresholds, and exact viewport;
- semantic accessibility defaults to `not-evaluated`, and human review defaults to `required`, so a pixel pass
  cannot be relabelled as accessibility or product acceptance.

This report proves only the result-model and negative-control behavior. The existing M11 architecture fixture
has separate Chromium/WebKit/axe evidence. Complete workflow accessibility, visual baselines, contrast,
screen-reader/manual review, and assembled browser results remain M11-V01/M13-V05 work.
