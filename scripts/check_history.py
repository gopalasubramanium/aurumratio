"""Compare a freshly built series with the copy already committed.

Usage: python scripts/check_history.py OLD.csv NEW.csv [tolerance]

Months that were already published should not move much. Sources do revise
(Shiller interpolates recent figures), so small changes pass. A large change
in an old month usually means a broken download or a changed column, and the
update should stop until someone has looked.
"""
import sys
import pandas as pd


def main(old_path, new_path, tol=0.03):
    old, new = pd.read_csv(old_path, index_col='date'), pd.read_csv(new_path, index_col='date')
    both = old.index.intersection(new.index)
    if len(both) < len(old) - 1:
        sys.exit(f'{new_path}: {len(old) - len(both)} months that were published are missing from the new file')
    problems = []
    for col in ('gold_usd', 'fx', 'tri'):
        if col not in old or col not in new:
            continue
        gap = (new.loc[both, col] / old.loc[both, col] - 1).abs()
        gap = gap.iloc[:-2]  # the two newest months are allowed to settle
        bad = gap[gap > tol]
        if len(bad):
            problems.append(f'{col}: {len(bad)} months moved by more than {tol:.0%}, largest {bad.max():.1%} in {bad.idxmax()}')
    if problems:
        sys.exit(new_path + ' differs from the published history. ' + '; '.join(problems))
    print(f'{new_path}: {len(both)} published months unchanged within {tol:.0%}; {len(new) - len(both)} new')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], float(sys.argv[3]) if len(sys.argv) > 3 else 0.03)
