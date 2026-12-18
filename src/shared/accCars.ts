// The cars in Assetto Corsa Competizione, by the carModelType number ACC writes in a custom
// car's JSON file (Documents\Assetto Corsa Competizione\Customs\Cars). Names and numbers only:
// the app ships no ACC templates or models. Users import their own (see src/main/acc.ts).
// Numbers are from ACC's broadcasting SDK and the community lists of custom car files.

export type AccClass = 'GT3' | 'GT4' | 'GT2' | 'Cup' | 'ST' | 'TCX'

export interface AccCar {
  /** carModelType in ACC's car JSON. */
  modelType: number
  name: string
  year: number
  cls: AccClass
}

export const ACC_CARS: AccCar[] = [
  { modelType: 0, name: 'Porsche 991 GT3 R', year: 2018, cls: 'GT3' },
  { modelType: 1, name: 'Mercedes-AMG GT3', year: 2015, cls: 'GT3' },
  { modelType: 2, name: 'Ferrari 488 GT3', year: 2018, cls: 'GT3' },
  { modelType: 3, name: 'Audi R8 LMS', year: 2015, cls: 'GT3' },
  { modelType: 4, name: 'Lamborghini Huracan GT3', year: 2015, cls: 'GT3' },
  { modelType: 5, name: 'McLaren 650S GT3', year: 2015, cls: 'GT3' },
  { modelType: 6, name: 'Nissan GT-R Nismo GT3', year: 2018, cls: 'GT3' },
  { modelType: 7, name: 'BMW M6 GT3', year: 2017, cls: 'GT3' },
  { modelType: 8, name: 'Bentley Continental GT3', year: 2018, cls: 'GT3' },
  { modelType: 9, name: 'Porsche 991 II GT3 Cup', year: 2017, cls: 'Cup' },
  { modelType: 10, name: 'Nissan GT-R Nismo GT3', year: 2015, cls: 'GT3' },
  { modelType: 11, name: 'Bentley Continental GT3', year: 2015, cls: 'GT3' },
  { modelType: 12, name: 'Aston Martin V12 Vantage GT3', year: 2013, cls: 'GT3' },
  { modelType: 13, name: 'Reiter Engineering R-EX GT3', year: 2017, cls: 'GT3' },
  { modelType: 14, name: 'Emil Frey Jaguar G3', year: 2012, cls: 'GT3' },
  { modelType: 15, name: 'Lexus RC F GT3', year: 2016, cls: 'GT3' },
  { modelType: 16, name: 'Lamborghini Huracan GT3 Evo', year: 2019, cls: 'GT3' },
  { modelType: 17, name: 'Honda NSX GT3', year: 2017, cls: 'GT3' },
  { modelType: 18, name: 'Lamborghini Huracan Super Trofeo', year: 2015, cls: 'ST' },
  { modelType: 19, name: 'Audi R8 LMS Evo', year: 2019, cls: 'GT3' },
  { modelType: 20, name: 'Aston Martin V8 Vantage GT3', year: 2019, cls: 'GT3' },
  { modelType: 21, name: 'Honda NSX GT3 Evo', year: 2019, cls: 'GT3' },
  { modelType: 22, name: 'McLaren 720S GT3', year: 2019, cls: 'GT3' },
  { modelType: 23, name: 'Porsche 991 II GT3 R', year: 2019, cls: 'GT3' },
  { modelType: 24, name: 'Ferrari 488 GT3 Evo', year: 2020, cls: 'GT3' },
  { modelType: 25, name: 'Mercedes-AMG GT3 Evo', year: 2020, cls: 'GT3' },
  { modelType: 26, name: 'Ferrari 488 Challenge Evo', year: 2020, cls: 'Cup' },
  { modelType: 27, name: 'BMW M2 CS Racing', year: 2020, cls: 'TCX' },
  { modelType: 28, name: 'Porsche 992 GT3 Cup', year: 2021, cls: 'Cup' },
  { modelType: 29, name: 'Lamborghini Huracan Super Trofeo Evo 2', year: 2021, cls: 'ST' },
  { modelType: 30, name: 'BMW M4 GT3', year: 2021, cls: 'GT3' },
  { modelType: 31, name: 'Audi R8 LMS GT3 Evo II', year: 2022, cls: 'GT3' },
  { modelType: 32, name: 'Ferrari 296 GT3', year: 2023, cls: 'GT3' },
  { modelType: 33, name: 'Lamborghini Huracan GT3 Evo 2', year: 2023, cls: 'GT3' },
  { modelType: 34, name: 'Porsche 992 GT3 R', year: 2023, cls: 'GT3' },
  { modelType: 35, name: 'McLaren 720S GT3 Evo', year: 2023, cls: 'GT3' },
  { modelType: 36, name: 'Ford Mustang GT3', year: 2024, cls: 'GT3' },
  { modelType: 50, name: 'Alpine A110 GT4', year: 2018, cls: 'GT4' },
  { modelType: 51, name: 'Aston Martin Vantage GT4', year: 2018, cls: 'GT4' },
  { modelType: 52, name: 'Audi R8 LMS GT4', year: 2018, cls: 'GT4' },
  { modelType: 53, name: 'BMW M4 GT4', year: 2018, cls: 'GT4' },
  { modelType: 55, name: 'Chevrolet Camaro GT4.R', year: 2017, cls: 'GT4' },
  { modelType: 56, name: 'Ginetta G55 GT4', year: 2012, cls: 'GT4' },
  { modelType: 57, name: 'KTM X-Bow GT4', year: 2016, cls: 'GT4' },
  { modelType: 58, name: 'Maserati MC GT4', year: 2016, cls: 'GT4' },
  { modelType: 59, name: 'McLaren 570S GT4', year: 2016, cls: 'GT4' },
  { modelType: 60, name: 'Mercedes-AMG GT4', year: 2016, cls: 'GT4' },
  { modelType: 61, name: 'Porsche 718 Cayman GT4 Clubsport', year: 2019, cls: 'GT4' },
  { modelType: 80, name: 'Audi R8 LMS GT2', year: 2021, cls: 'GT2' },
  { modelType: 82, name: 'KTM X-Bow GT2', year: 2021, cls: 'GT2' },
  { modelType: 83, name: 'Maserati MC20 GT2', year: 2023, cls: 'GT2' },
  { modelType: 84, name: 'Mercedes-AMG GT2', year: 2023, cls: 'GT2' },
  { modelType: 85, name: 'Porsche 911 GT2 RS CS Evo', year: 2023, cls: 'GT2' },
  { modelType: 86, name: 'Porsche 935', year: 2019, cls: 'GT2' }
]

/** "36 Ford Mustang GT3 (2024)": the car's folder in the app's ACC library. */
export function accFolderName(car: AccCar): string {
  return `${car.modelType} ${car.name} (${car.year})`
}

export function accCar(modelType: number): AccCar | undefined {
  return ACC_CARS.find((c) => c.modelType === modelType)
}

/** The car a path in the ACC library belongs to, read from its folder name. */
export function accCarForPath(path: string): AccCar | undefined {
  const parts = path.split(/[\\/]/)
  const i = parts.findIndex((p) => p === 'ACC')
  if (i < 0 || i + 1 >= parts.length) return undefined
  const m = /^(\d+) /.exec(parts[i + 1])
  return m ? accCar(Number(m[1])) : undefined
}
