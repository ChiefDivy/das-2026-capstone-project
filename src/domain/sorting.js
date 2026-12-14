export function mergeSort(items, compare) {
  if (!Array.isArray(items)) throw new TypeError('items must be an array');
  if (typeof compare !== 'function') throw new TypeError('compare must be a function');

  const copy = [...items];
  if (copy.length < 2) return copy;

  function sort(range) {
    if (range.length < 2) return range;
    const middle = Math.floor(range.length / 2);
    const left = sort(range.slice(0, middle));
    const right = sort(range.slice(middle));
    const merged = [];
    let leftIndex = 0;
    let rightIndex = 0;

    while (leftIndex < left.length && rightIndex < right.length) {
      if (compare(left[leftIndex], right[rightIndex]) <= 0) {
        merged.push(left[leftIndex]);
        leftIndex += 1;
      } else {
        merged.push(right[rightIndex]);
        rightIndex += 1;
      }
    }

    while (leftIndex < left.length) {
      merged.push(left[leftIndex]);
      leftIndex += 1;
    }
    while (rightIndex < right.length) {
      merged.push(right[rightIndex]);
      rightIndex += 1;
    }
    return merged;
  }

  return sort(copy);
}
