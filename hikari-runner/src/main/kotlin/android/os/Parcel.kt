package android.os

/** Minimal desktop stubs of android.os.Parcelable / Parcel. */
interface Parcelable {
    fun describeContents(): Int = 0
    fun writeToParcel(dest: Parcel, flags: Int) {}

    interface Creator<T> {
        fun createFromParcel(source: Parcel): T
        fun newArray(size: Int): Array<T?>
    }
}

class Parcel {
    companion object {
        @JvmStatic fun obtain(): Parcel = Parcel()
    }

    fun recycle() {}
}
