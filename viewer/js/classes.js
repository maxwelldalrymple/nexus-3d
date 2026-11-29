// What each run learns to tell apart: the data set's title and the name of every answer, in label order
// (the same order as sparc/data.py). Runs from before data sets other than MNIST have no training.data: MNIST.

const DATA = {
  mnist: { title: "MNIST digits", noun: "digit", names: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"] },
  fashion: {
    title: "Fashion-MNIST clothing", noun: "clothing",
    names: ["T-shirt", "Trousers", "Pullover", "Dress", "Coat", "Sandal", "Shirt", "Sneaker", "Bag", "Ankle boot"],
    short: ["Tee", "Trou", "Pull", "Dress", "Coat", "Sand", "Shirt", "Snkr", "Bag", "Boot"],
  },
  kmnist: {
    title: "Kuzushiji (Japanese characters)", noun: "character",
    names: ["お o", "き ki", "す su", "つ tsu", "な na", "は ha", "ま ma", "や ya", "れ re", "を wo"],
    short: ["お", "き", "す", "つ", "な", "は", "ま", "や", "れ", "を"],
  },
  organamnist: {
    title: "Organ CT scans", noun: "organ",
    names: ["Bladder", "Left femur", "Right femur", "Heart", "Left kidney", "Right kidney", "Liver",
      "Left lung", "Right lung", "Pancreas", "Spleen"],
    short: ["Blad", "Fem L", "Fem R", "Heart", "Kid L", "Kid R", "Liver", "Lung L", "Lung R", "Panc", "Splen"],
  },
  cifar10: {
    title: "CIFAR-10 photos", noun: "photo",
    names: ["Plane", "Car", "Bird", "Cat", "Deer", "Dog", "Frog", "Horse", "Ship", "Truck"],
  },
};

// { title, noun, names, short } for a run; an unknown data set falls back to numbered answers
export function classesOf(manifest) {
  const key = manifest.training?.data || "mnist";
  const n = manifest.training?.probs?.[0]?.length || 10;
  const d = DATA[key] || { title: key, noun: "class", names: Array.from({ length: n }, (_, i) => String(i)) };
  return { ...d, short: d.short || d.names, digits: key === "mnist" };
}
